import QtQuick
import QtQuick.Controls
import QtQuick.Dialogs
import QtQuick.Layouts
import QtCore
import Qt.labs.folderlistmodel
import Logos.Theme
import Logos.Controls
import Logos.Icons
import "Utils.js" as Utils

// qmllint disable unqualified
LogosFrame {
    id: root

    backgroundColor: Theme.palette.backgroundSecondary
    borderColor: "transparent"
    radius: Theme.spacing.radiusLarge

    property var backend: MockBackend
    property bool running: false
    property var manifests: []
    property bool isDownloading: false
    property string downloadingCid: ""
    property string downloadFolderPath: ""
    property var deleting: ({})
    // { cid: path }, kept until the node confirms the delete.
    property var filesToDelete: ({})
    // Cids whose download goes over Mix, not advertised. Every other one is direct.
    property var privateDownloads: ({})

    // Four 40px icon buttons, the gaps between them and the pill's own padding.
    readonly property int actionsColumnWidth: 40 * 4 + Theme.spacing.medium * 5

    // The names this node publishes, by label: { label: { cid, nameKey } }.
    // The module can't list them, so the UI keeps them.
    property var publishedNames: ({})

    Settings {
        id: publishedNamesStore
        category: "PublishedNames"
        property string entries: "{}"
    }

    function loadPublishedNames() {
        try {
            root.publishedNames = JSON.parse(publishedNamesStore.entries)
        } catch (e) {
            root.publishedNames = {}
        }
    }

    function recordPublished(label, cid, nameKey) {
        var n = Object.assign({}, root.publishedNames)
        n[label] = {
            "cid": cid,
            "nameKey": nameKey
        }
        root.publishedNames = n
        publishedNamesStore.entries = JSON.stringify(n)
    }

    function forgetPublished(label) {
        if (!root.publishedNames[label])
            return
        var n = Object.assign({}, root.publishedNames)
        delete n[label]
        root.publishedNames = n
        publishedNamesStore.entries = JSON.stringify(n)
    }

    // Names whose publish runs in the node, with the dataset they go to: { label: cid }.
    property var publishingLabels: ({})

    // cid: the dataset the name goes to, or "" once the publish ends.
    function setPublishingLabel(label, cid) {
        var p = Object.assign({}, root.publishingLabels)
        if (cid) {
            p[label] = cid
        } else {
            delete p[label]
        }
        root.publishingLabels = p
    }

    // A running publish can't be cancelled: its dataset can't be deleted until it ends.
    function isPublishingTo(cid) {
        for (var label in root.publishingLabels) {
            if (root.publishingLabels[label] === cid)
                return true
            // A move in flight: the name still points to the old dataset.
            var entry = root.publishedNames[label]
            if (entry && entry.cid === cid)
                return true
        }
        return false
    }

    // A publish, a delete or a download in flight may get no event once the node stops.
    onRunningChanged: {
        if (!root.running) {
            root.publishingLabels = {}
            root.deleting = {}
            root.isDownloading = false
            root.downloadingCid = ""
        }
    }

    // The tab shown: "manifests" or "names".
    property string view: "manifests"

    // Called by the tabs, and by a test: it can't fire a typed signal.
    function showView(name) {
        viewTabs.currentIndex = name === "names" ? 1 : 0
    }

    // The name the dataset is published under, or null.
    function publishedNameOf(cid) {
        for (var label in root.publishedNames) {
            if (root.publishedNames[label].cid === cid) {
                return {
                    "label": label,
                    "nameKey": root.publishedNames[label].nameKey
                }
            }
        }
        return null
    }

    property var addedDates: ({})

    Settings {
        id: addedDatesStore
        category: "ManifestAddedDates"
        property string entries: "{}"
    }

    function loadAddedDates() {
        try {
            root.addedDates = JSON.parse(addedDatesStore.entries)
        } catch (e) {
            root.addedDates = {}
        }
    }

    function recordAdded(cid) {
        if (!cid || root.addedDates[cid])
            return
        var d = Object.assign({}, root.addedDates)
        d[cid] = new Date().toISOString()
        root.addedDates = d
        addedDatesStore.entries = JSON.stringify(d)
    }

    function forgetAdded(cid) {
        if (!cid || !root.addedDates[cid])
            return
        var d = Object.assign({}, root.addedDates)
        delete d[cid]
        root.addedDates = d
        addedDatesStore.entries = JSON.stringify(d)
    }

    function formatAdded(cid) {
        var iso = root.addedDates[cid]
        return iso ? Qt.formatDateTime(new Date(iso), "dd MMM yyyy") : "-"
    }

    // A manifest is "downloaded" when a file with its name sits in the download
    // folder: the download button then has nothing left to do.
    FolderListModel {
        id: downloadFolder
        folder: root.downloadFolderPath
        showDirs: false
        showHidden: false
        nameFilters: ["*"]
    }

    // The filename comes from the sharer: drop the folders and the leading dots.
    function localName(item) {
        return (item.filename || "").split(/[\/\\]/).pop().replace(/^\.+/, "") || item.cid || "download"
    }

    // On Windows and macOS, Book.pdf and book.pdf are the same file.
    function isSameFile(a, b) {
        const ignoreCase = Qt.platform.os === "windows" || Qt.platform.os === "osx"
        return ignoreCase ? a.toLowerCase() === b.toLowerCase() : a === b
    }

    // The path of the file in the download folder, or "" when there is none.
    function downloadedPath(name) {
        for (var i = 0; i < downloadFolder.count; i++) {
            if (root.isSameFile(downloadFolder.get(i, "fileName"), name)) {
                return downloadFolder.get(i, "filePath")
            }
        }
        return ""
    }

    function localNameOf(cid) {
        const manifest = root.manifests.find(m => m.cid === cid)
        return manifest ? root.localName(manifest) : ""
    }

    function isDownloaded(item) {
        return !!item && root.downloadedPath(root.localName(item)).length > 0
    }

    function canDelete(cid) {
        const isDeleting = !!root.deleting[cid]
        // The delete would remove the file the download writes.
        const isDownloadingFile = root.downloadingCid.length > 0
                                && root.isSameFile(root.localNameOf(cid), root.localNameOf(root.downloadingCid))
        const isPublishing = root.isPublishingTo(cid)
        return root.running && !isDeleting && !isDownloadingFile && !isPublishing
    }

    function canDownload(cid) {
        const isDeletingFile = Object.keys(root.deleting).some(
                                 other => root.isSameFile(root.localNameOf(other), root.localNameOf(cid)))
        return root.running && !root.isDownloading && !isDeletingFile
    }

    function startDownload(cid, name, size, isPrivate) {
        // In a URL, # ? and % have a special meaning: encode the name.
        // Example: report#2.pdf gives file:///home/me/report%232.pdf.
        const dest = root.downloadFolderPath.replace(/\/$/, "") + "/" + encodeURIComponent(name)
        // The download widget shows "Looking for peers...".
        root.downloadRequested()
        root.backend.downloadFile(cid, dest, size, isPrivate)
    }

    // Without Mix the choice is kept but not applied.
    function isPrivateDownload(item) {
        return !!item && !!root.privateDownloads[item.cid] && root.backend.mixRunning
    }

    function togglePrivateDownload(cid) {
        var p = Object.assign({}, root.privateDownloads)
        if (p[cid]) {
            delete p[cid]
        } else {
            p[cid] = true
        }
        root.privateDownloads = p
    }

    function markDeleting(cid) {
        var d = Object.assign({}, root.deleting)
        d[cid] = true
        root.deleting = d
    }

    function unmarkDeleting(cid) {
        var d = Object.assign({}, root.deleting)
        delete d[cid]
        root.deleting = d
    }

    function pruneDeleting() {
        var d = {}
        for (var i = 0; i < root.manifests.length; i++) {
            var cid = root.manifests[i].cid
            if (root.deleting[cid]) {
                d[cid] = true
            }
        }
        root.deleting = d
    }

    signal downloadRequested

    // Background manifest fetches in progress / failed. Each entry:
    // { cid, status: "resolving" | "fetching" | "error", error }. A "resolving"
    // entry holds a name key in cid, until the node gives its dataset cid. Shown as rows above the
    // real manifests until the fetch resolves (success refreshes the list and
    // prunes the row; failure switches it to "error" until dismissed).
    property var pending: []
    // Sorted by the column the user picked, newest first by default. Fetches in
    // progress stay on top: they are what the user is waiting for.
    property string sortRole: "added"
    property int sortOrder: Qt.DescendingOrder

    property var rows: {
        const dir = root.sortOrder === Qt.AscendingOrder ? 1 : -1
        const dates = root.addedDates
        const list = root.manifests.slice().sort(function (a, b) {
            let r
            if (root.sortRole === "datasetSize")
                r = (parseInt(a.datasetSize) || 0) - (parseInt(b.datasetSize) || 0)
            else if (root.sortRole === "added")
                r = (dates[a.cid] || "").localeCompare(dates[b.cid] || "")
            else
                r = (a.filename || "").localeCompare(b.filename || "")
            if (r === 0)
                r = (a.cid || "").localeCompare(b.cid || "")
            return r * dir
        })
        return root.pending.concat(list)
    }

    // LogosTable reads its row through the delegate's `model`, which a plain JS
    // array does not populate — the rows are mirrored into a ListModel.
    ListModel {
        id: rowsModel
    }

    function rebuildRows() {
        rowsModel.clear()
        for (var i = 0; i < root.rows.length; i++) {
            var r = root.rows[i]
            rowsModel.append({
                                 "cid": r.cid || "",
                                 "filename": r.filename || "",
                                 "mimetype": r.mimetype || "",
                                 "datasetSize": String(r.datasetSize || 0),
                                 "status": r.status || "",
                                 "error": r.error || "",
                                 "added": root.formatAdded(r.cid || "")
                             })
        }
    }

    onRowsChanged: root.rebuildRows()

    Component.onCompleted: {
        root.loadAddedDates()
        root.loadPublishedNames()
        root.rebuildRows()
    }

    function addPending(cid, status) {
        for (var i = 0; i < root.pending.length; i++)
            if (root.pending[i].cid === cid)
                return
        var p = root.pending.slice()
        p.unshift({
            "cid": cid,
            "status": status,
            "error": ""
        })
        root.pending = p
    }

    function failPending(cid, error) {
        var p = root.pending.slice()
        for (var i = 0; i < p.length; i++) {
            if (p[i].cid === cid) {
                p[i] = {
                    "cid": cid,
                    "status": "error",
                    "error": error
                }
                root.pending = p
                return
            }
        }
    }

    function dismissPending(cid) {
        root.pending = root.pending.filter(function (e) {
            return e.cid !== cid
        })
    }

    function prunePending() {
        var existing = {}
        for (var i = 0; i < root.manifests.length; i++)
            existing[root.manifests[i].cid] = true
        root.pending = root.pending.filter(function (e) {
            return !(e.status === "fetching" && existing[e.cid])
        })
    }

    // property var manifests: [{
    //         "cid": "1234",
    //         "filename": "Claude.jpg",
    //         "mimetype": "image/jpg",
    //         "size": 12222
    //     }]

    // Logos module packages: the node only knows them by their extension.
    function isLgx(item) {
        return !!item && (item.filename || "").toLowerCase().endsWith(".lgx")
    }

    // The badged icons claim a type: anything the node does not name as image,
    // video or document gets the package icon rather than a wrong badge.
    function fileIcon(item) {
        if (root.isLgx(item))
            return "assets/lgx-package-icon.svg"
        const m = (item.mimetype || "").toLowerCase()
        if (m.indexOf("video/") === 0)
            return "assets/videos.svg"
        if (m.indexOf("image/") === 0)
            return "assets/images.svg"
        if (m === "application/pdf" || m.indexOf("text/") === 0
                || m.indexOf("document") >= 0 || m.indexOf("word") >= 0)
            return "assets/documents.svg"
        return "assets/archive-package-icon.svg"
    }

    implicitWidth: 1200
    implicitHeight: 400

    NameTargetPopup {
        id: nameTargetPopup
        backend: root.backend
        running: root.running
        manifests: root.manifests
        publishedNames: root.publishedNames
        publishingLabels: root.publishingLabels
    }

    ConfirmPopup {
        id: deletePopup
        objectName: "deletePopup"

        property string cid: ""

        readonly property string fileMessage: "The node deletes this file and stops sharing it. This can't be undone:"
        readonly property string manifestMessage: "The node deletes this manifest, and its data if it has any."

        title: filePath.length > 0 ? "Delete the file" : "Delete the manifest"
        message: filePath.length > 0 ? fileMessage : manifestMessage
        confirmText: "Delete"
        canConfirm: root.canDelete(deletePopup.cid)
        onConfirmed: {
            root.filesToDelete[deletePopup.cid] = deletePopup.filePath
            root.backend.remove(deletePopup.cid)
        }
    }

    ConfirmPopup {
        id: overwritePopup
        objectName: "overwritePopup"

        property string cid: ""
        property real datasetSize: 0
        property bool isPrivate: false

        title: "Overwrite the file"
        message: "The download overwrites this file. This can't be undone:"
        confirmText: "Overwrite"
        canConfirm: root.canDownload(overwritePopup.cid)
        onConfirmed: root.startDownload(overwritePopup.cid, overwritePopup.filename,
                                        overwritePopup.datasetSize, overwritePopup.isPrivate)
    }

    ColumnLayout {
        anchors.fill: parent
        spacing: Theme.spacing.small

        Connections {
            target: root.backend

            function onManifestsUpdated(manifests) {
                root.manifests = manifests
                root.prunePending()
                root.pruneDeleting()
            }

            function onRemoveStarted(cid) {
                root.markDeleting(cid)
                root.forgetAdded(cid)
                // A name must not point to a dataset the node deletes.
                var published = root.publishedNameOf(cid)
                if (published) {
                    root.backend.unpublishName(published.label)
                }
                if (root.privateDownloads[cid]) {
                    root.togglePrivateDownload(cid)
                }
            }

            function onRemoveCompleted(cid) {
                const filePath = root.filesToDelete[cid]
                delete root.filesToDelete[cid]
                if (filePath) {
                    root.backend.deleteFile(filePath)
                }
            }

            function onRemoveFailed(cid, error) {
                root.unmarkDeleting(cid)
                delete root.filesToDelete[cid]
            }

            function onManifestFetchStarted(cid, isPrivate) {
                root.addPending(cid, "fetching")
                root.recordAdded(cid)
                // The download follows the mode of the fetch.
                if (isPrivate !== !!root.privateDownloads[cid]) {
                    root.togglePrivateDownload(cid)
                }
            }

            function onUploadCompleted(cid) {
                root.recordAdded(cid)
            }

            function onNamePublishStarted(label, cid) {
                root.setPublishingLabel(label, cid)
            }

            function onNamePublished(label, cid, nameKey) {
                root.setPublishingLabel(label, "")
                root.recordPublished(label, cid, nameKey)
            }

            function onNamePublishFailed(label, cid, error) {
                root.setPublishingLabel(label, "")
            }

            function onNameUnpublished(label) {
                root.forgetPublished(label)
            }

            function onNameResolveStarted(nameKey) {
                root.addPending(nameKey, "resolving")
            }

            // The manifest fetch of the dataset cid takes over with its own row.
            function onNameResolved(nameKey, cid) {
                root.dismissPending(nameKey)
            }

            function onNameResolveFailed(nameKey, error) {
                root.failPending(nameKey, error)
            }

            function onManifestFetchFailed(cid, error) {
                root.failPending(cid, error)
            }

            function onDownloadStarted(cid, filename, total) {
                root.isDownloading = true
                root.downloadingCid = cid
            }

            function onDownloadCompleted(cid) {
                root.isDownloading = false
                root.downloadingCid = ""
            }

            function onDownloadCancelled(cid) {
                root.isDownloading = false
                root.downloadingCid = ""
            }

            function onDownloadFailed(cid, error) {
                root.isDownloading = false
                root.downloadingCid = ""
            }
        }

        // ── Title row ─────────────────────────────────────────────────────────
        RowLayout {
            Layout.fillWidth: true
            spacing: Theme.spacing.medium

            // The Switch Toggle of the Basecamp design.
            LogosTabBar {
                id: viewTabs
                // Sets root.view. A click on a tab and showView both change the current tab.
                onCurrentIndexChanged: root.view = currentIndex === 1 ? "names" : "manifests"

                LogosTabButton {
                    objectName: "manifestsTab"
                    text: "Manifests"
                }

                LogosTabButton {
                    objectName: "namesTab"
                    text: "Names"
                }
            }

            Item {
                Layout.fillWidth: true
            }

            LogosButton {
                objectName: "newNameButton"
                visible: root.view === "names"
                radius: Theme.spacing.radiusLarge
                text: "New name"
                compact: true
                variant: LogosButton.Variant.Secondary
                background: CardButtonBackground {}
                enabled: root.running
                onClicked: nameTargetPopup.openForNew("")
            }

            LogosIcon {
                objectName: "openFolderButton"
                Layout.alignment: Qt.AlignVCenter
                Layout.preferredWidth: 20
                Layout.preferredHeight: 20
                // Hidden: inside basecamp the QML sandbox blocks the URL passed
                // to Qt.openUrlExternally, so the button silently does nothing.
                visible: false
                source: Qt.resolvedUrl("assets/external-link-line.svg")
                color: Theme.palette.textTertiary

                HoverHandler {
                    id: openFolderHover
                }

                LogosToolTip {
                    text: "Open the download folder"
                    visible: openFolderHover.hovered
                }

                MouseArea {
                    anchors.fill: parent
                    cursorShape: Qt.PointingHandCursor
                    onClicked: Qt.openUrlExternally(root.downloadFolderPath)
                }
            }
        }

        Item {
            Layout.fillWidth: true
            Layout.fillHeight: true

            // ── Vue liste ────────────────────────────────────────────────────
            NamesList {
                anchors.fill: parent
                visible: root.view === "names"
                backend: root.backend
                running: root.running
                publishedNames: root.publishedNames
                manifests: root.manifests
                publishingLabels: root.publishingLabels
                onChangeRequested: function (label, cid) {
                    nameTargetPopup.openForChange(label, cid)
                }
            }

            LogosTable {
                id: manifestList
                anchors.fill: parent
                visible: root.view === "manifests"
                model: rowsModel
                rowHeight: 72
                emptyText: "No manifests yet"
                sortRole: root.sortRole
                sortOrder: root.sortOrder

                onSortRequested: function (role, order) {
                    root.sortRole = role
                    root.sortOrder = order
                }

                emptyDelegate: Component {
                    ColumnLayout {
                        spacing: Theme.spacing.small

                        DotIcon {
                            pattern: [0, 0, 1, 0, 0, 0, 1, 0, 1, 0, 1, 0, 0, 0, 1, 0, 1, 0, 1, 0, 0, 0, 1, 0, 0]
                            dotColor: Theme.palette.textMuted
                            activeOpacity: 0.25
                            Layout.alignment: Qt.AlignHCenter
                        }

                        LogosText {
                            text: "No manifests yet"
                            color: Theme.palette.textMuted
                            font.pixelSize: Theme.typography.secondaryText
                            Layout.alignment: Qt.AlignHCenter
                        }
                    }
                }

                columns: [
                    LogosTableColumn {
                        title: "Manifest"
                        role: "filename"
                        sortable: true
                        minWidth: 240
                        fillWidth: true
                        cellDelegate: Component {
                            Item {
                                id: manifestCell
                                readonly property bool rowDeleting: rowItem && root.deleting[rowItem.cid] === true

                                Image {
                                    id: typeIcon
                                    anchors.left: parent.left
                                    anchors.verticalCenter: parent.verticalCenter
                                    visible: rowItem && !rowItem.status
                                    source: rowItem ? root.fileIcon(rowItem) : ""
                                    width: 32
                                    height: 32
                                    fillMode: Image.PreserveAspectFit
                                }

                                BusyIndicator {
                                    anchors.left: parent.left
                                    anchors.verticalCenter: parent.verticalCenter
                                    width: 32
                                    height: 32
                                    running: rowItem && (rowItem.status === "fetching" || rowItem.status === "resolving")
                                    visible: running
                                }

                                LogosIcon {
                                    anchors.left: parent.left
                                    anchors.verticalCenter: parent.verticalCenter
                                    visible: rowItem && rowItem.status === "error"
                                    source: LogosIcons.warning
                                    color: Theme.palette.error
                                    brightness: 1.0
                                    width: 32
                                    height: 32
                                }

                                Column {
                                    // Anchored to the icon, hidden or not: the
                                    // text starts at the same place on every row.
                                    anchors.left: typeIcon.right
                                    anchors.leftMargin: Theme.spacing.medium
                                    anchors.right: copyBtn.left
                                    anchors.rightMargin: Theme.spacing.medium
                                    anchors.verticalCenter: parent.verticalCenter
                                    spacing: 2

                                    Row {
                                        width: parent.width
                                        spacing: Theme.spacing.small

                                        LogosText {
                                            // Elides first: the name stays readable.
                                            width: Math.min(implicitWidth, parent.width
                                                            - (nameText.visible ? nameText.width + parent.spacing : 0))
                                            text: {
                                                if (!rowItem)
                                                    return ""
                                                if (rowItem.status === "fetching")
                                                    return "Fetching..."
                                                if (rowItem.status === "resolving")
                                                    return "Resolving name..."
                                                if (rowItem.status === "error")
                                                    return rowItem.error || "Failed"
                                                return manifestCell.rowDeleting ? "Deleting..."
                                                                                : (rowItem.filename || "Untitled")
                                            }
                                            textFormat: Text.PlainText
                                            color: rowItem && rowItem.status === "error" ? Theme.palette.error
                                                                                         : Theme.palette.text
                                            font.pixelSize: Theme.typography.primaryText
                                            font.weight: Theme.typography.weightBold
                                            elide: Text.ElideRight

                                            HoverHandler {
                                                id: statusHover
                                            }

                                            LogosToolTip {
                                                text: rowItem ? (rowItem.error || "") : ""
                                                visible: rowItem && rowItem.status === "error" && statusHover.hovered
                                            }
                                        }

                                        // The name the dataset is published under, orange like the globe.
                                        LogosText {
                                            id: nameText
                                            readonly property var publishedName: rowItem && !rowItem.status
                                                                                 ? root.publishedNameOf(rowItem.cid) : null
                                            visible: !!publishedName && !manifestCell.rowDeleting
                                            text: publishedName ? "· " + publishedName.label : ""
                                            color: Theme.palette.accentOrange
                                            font.pixelSize: Theme.typography.primaryText
                                            font.weight: Theme.typography.weightBold
                                        }
                                    }

                                    LogosText {
                                        width: parent.width
                                        text: rowItem ? rowItem.cid : ""
                                        color: Theme.palette.textSecondary
                                        font.pixelSize: Theme.typography.secondaryText
                                        elide: Text.ElideMiddle

                                        HoverHandler {
                                            id: cidHover
                                        }

                                        LogosToolTip {
                                            text: rowItem ? rowItem.cid : ""
                                            visible: cidHover.hovered
                                        }
                                    }
                                }

                                LogosCopyButton {
                                    id: copyBtn
                                    anchors.right: parent.right
                                    anchors.verticalCenter: parent.verticalCenter
                                    visible: rowItem && !rowItem.status
                                    value: rowItem ? rowItem.cid : ""
                                    // Match the download / delete buttons on the row.
                                    size: 40
                                    iconSize: 20
                                    background: IconButtonBackground {}
                                }
                            }
                        }
                    },
                    LogosTableColumn {
                        title: "Mimetype"
                        role: "mimetype"
                        minWidth: 100
                        preferredWidth: 100
                        cellDelegate: Component {
                            Item {
                                LogosText {
                                    anchors.fill: parent
                                    verticalAlignment: Text.AlignVCenter
                                    text: rowItem ? (rowItem.status ? "-" : (rowItem.mimetype || "")) : ""
                                    textFormat: Text.PlainText
                                    color: Theme.palette.text
                                    font.pixelSize: Theme.typography.secondaryText
                                    elide: Text.ElideRight
                                }
                            }
                        }
                    },
                    LogosTableColumn {
                        title: "Size"
                        role: "datasetSize"
                        sortable: true
                        minWidth: 80
                        preferredWidth: 80
                        cellDelegate: Component {
                            Item {
                                LogosText {
                                    anchors.fill: parent
                                    verticalAlignment: Text.AlignVCenter
                                    text: rowItem ? (rowItem.status ? "-" : Utils.formatBytes(
                                                         parseInt(rowItem.datasetSize))) : ""
                                    color: Theme.palette.text
                                    font.pixelSize: Theme.typography.secondaryText
                                }
                            }
                        }
                    },
                    LogosTableColumn {
                        title: "Date added"
                        role: "added"
                        sortable: true
                        minWidth: 120
                        preferredWidth: 120
                        cellDelegate: Component {
                            Item {
                                LogosText {
                                    anchors.fill: parent
                                    verticalAlignment: Text.AlignVCenter
                                    text: rowItem ? (rowItem.status ? "-" : rowItem.added) : ""
                                    color: Theme.palette.text
                                    font.pixelSize: Theme.typography.secondaryText
                                    elide: Text.ElideRight
                                }
                            }
                        }
                    },
                    LogosTableColumn {
                        title: "Actions"
                        minWidth: root.actionsColumnWidth
                        preferredWidth: root.actionsColumnWidth
                        cellPadding: 0
                        alignment: Qt.AlignHCenter | Qt.AlignVCenter
                        cellDelegate: Component {
                            Item {
                                id: actionsCell
                                readonly property bool rowDeleting: rowItem && root.deleting[rowItem.cid] === true
                                readonly property bool rowDownloading: rowItem && root.downloadingCid === rowItem.cid

                                Rectangle {
                                    id: actionsPill
                                    anchors.centerIn: parent
                                    color: Theme.palette.backgroundInset
                                    radius: Theme.spacing.radiusLarge
                                    visible: rowItem && !rowItem.status
                                    // Same width on every row, even without the delete button.
                                    implicitWidth: root.actionsColumnWidth
                                    implicitHeight: actionsRow.implicitHeight + Theme.spacing.small * 2

                                    Row {
                                        id: actionsRow
                                        anchors.centerIn: parent
                                        spacing: Theme.spacing.medium

                                        readonly property bool rowDownloaded: root.isDownloaded(rowItem)

                                        PrivateToggle {
                                            isPrivate: root.isPrivateDownload(rowItem)
                                            // Mix carries private transfers. A running download keeps the mode it started with.
                                            enabled: root.backend.mixRunning && !actionsCell.rowDeleting
                                                     && !actionsCell.rowDownloading
                                            onClicked: root.togglePrivateDownload(rowItem.cid)
                                        }

                                        LogosIconButton {
                                            objectName: "cancelDownloadButton"
                                            // Takes the place of the download button while the row downloads.
                                            visible: actionsCell.rowDownloading
                                            iconSource: Qt.resolvedUrl("assets/close-circle-line.svg")
                                            background: IconButtonBackground {}
                                            enabled: root.running

                                            LogosToolTip {
                                                text: "Cancel the download"
                                                visible: parent.hovered
                                            }

                                            onClicked: root.backend.cancelDownload(rowItem.cid)
                                        }

                                        LogosIconButton {
                                            objectName: "downloadButton"
                                            visible: !actionsCell.rowDownloading
                                            iconSource: Qt.resolvedUrl("assets/download-2-fill.svg")
                                            iconColor: actionsRow.rowDownloaded ? Theme.palette.accentOrange
                                                                                : Theme.palette.textTertiary
                                            background: IconButtonBackground {
                                                highlighted: actionsRow.rowDownloaded
                                            }
                                            enabled: !!rowItem && root.canDownload(rowItem.cid)

                                            LogosToolTip {
                                                text: actionsRow.rowDownloaded
                                                      ? "Already in the download folder — click to download again"
                                                      : "Download"
                                                visible: parent.hovered
                                            }

                                            onClicked: {
                                                const name = root.localName(rowItem)
                                                const size = parseInt(rowItem.datasetSize) || 0
                                                const isPrivate = root.isPrivateDownload(rowItem)
                                                if (!root.isDownloaded(rowItem)) {
                                                    root.startDownload(rowItem.cid, name, size, isPrivate)
                                                    return
                                                }
                                                overwritePopup.cid = rowItem.cid
                                                overwritePopup.filename = name
                                                overwritePopup.filePath = root.downloadedPath(name)
                                                overwritePopup.datasetSize = size
                                                overwritePopup.isPrivate = isPrivate
                                                overwritePopup.open()
                                            }
                                        }

                                        LogosIconButton {
                                            // One per row, so a test can pick the row by its filename.
                                            objectName: "publishNameButton_" + (rowItem ? rowItem.filename : "")
                                            readonly property var publishedName: rowItem ? root.publishedNameOf(rowItem.cid) : null
                                            iconSource: Qt.resolvedUrl("assets/global-line-white.svg")
                                            // Orange while the dataset is published under a name.
                                            iconColor: publishedName ? Theme.palette.accentOrange
                                                                     : Theme.palette.textTertiary
                                            background: IconButtonBackground {
                                                highlighted: !!parent.publishedName
                                            }
                                            enabled: root.running && !actionsCell.rowDeleting

                                            LogosToolTip {
                                                text: parent.publishedName ? "Published as " + parent.publishedName.label
                                                                           : "Publish under a name"
                                                visible: parent.hovered
                                            }

                                            // Names live in the Names tab. A dataset without one starts a new name there.
                                            onClicked: {
                                                root.showView("names")
                                                if (publishedName) {
                                                    nameTargetPopup.openForChange(publishedName.label, rowItem.cid)
                                                } else {
                                                    nameTargetPopup.openForNew(rowItem.cid)
                                                }
                                            }
                                        }

                                        LogosIconButton {
                                            objectName: "deleteButton"
                                            visible: !root.isLgx(rowItem)
                                            iconSource: Qt.resolvedUrl("assets/delete-bin-2-line.svg")
                                            background: IconButtonBackground {}
                                            enabled: !!rowItem && root.canDelete(rowItem.cid)
                                            onClicked: {
                                                if (rowItem.cid.length > 0) {
                                                    const name = root.localName(rowItem)
                                                    deletePopup.cid = rowItem.cid
                                                    deletePopup.filename = name
                                                    deletePopup.filePath = root.downloadedPath(name)
                                                    deletePopup.open()
                                                }
                                            }
                                        }
                                    }
                                }

                                LogosText {
                                    anchors.centerIn: parent
                                    visible: rowItem && (rowItem.status === "fetching" || rowItem.status === "resolving")
                                    text: "-"
                                    color: Theme.palette.text
                                    font.pixelSize: Theme.typography.secondaryText
                                }

                                Rectangle {
                                    anchors.centerIn: parent
                                    color: Theme.palette.backgroundInset
                                    radius: Theme.spacing.radiusLarge
                                    visible: rowItem && rowItem.status === "error"
                                    implicitWidth: dismissRow.implicitWidth + Theme.spacing.medium * 2
                                    implicitHeight: dismissRow.implicitHeight + Theme.spacing.small * 2

                                    Row {
                                        id: dismissRow
                                        anchors.centerIn: parent
                                        spacing: Theme.spacing.medium

                                        LogosIconButton {
                                            objectName: "dismissButton"
                                            iconSource: Qt.resolvedUrl("assets/close-circle-line.svg")
                                            background: IconButtonBackground {}
                                            onClicked: root.dismissPending(rowItem.cid)
                                        }
                                    }
                                }
                            }
                        }
                    }
                ]
            }
        }
    }
}
