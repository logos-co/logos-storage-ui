import QtQuick
import QtQuick.Controls
import QtQuick.Layouts
import Logos.Theme
import Logos.Controls
import Logos.Layouts

// qmllint disable unqualified
// Everything the node reports in its debug info, one field per row.
LogosDialog {
    id: root

    objectName: "debugPopup"

    property var backend: MockBackend
    property bool running: false

    // The whole debug info as indented JSON, shown in place of the rows.
    property string json: ""
    readonly property bool showJson: viewTabs.currentIndex === 1

    // One row per displayed field: kind is "text", "mono" or "tag", tone only
    // colours a tag, copyable adds the copy button.
    ListModel {
        id: rowsModel
    }

    parent: Overlay.overlay
    preferredWidth: 920
    padding: 0
    closePolicy: Popup.CloseOnEscape
    backgroundColor: Theme.palette.background
    borderColor: Theme.palette.borderSecondary
    title: "Debug"

    onOpened: root.refresh()

    Connections {
        target: root.backend
        ignoreUnknownSignals: true

        function onDebugInfoUpdated(info) {
            root.setInfo(info)
        }
    }

    function refresh() {
        if (root.backend && (root.backend.isMock || root.running))
            root.backend.logDebugInfo()
    }

    function toneColor(tone) {
        if (tone === "success")
            return Theme.palette.success
        if (tone === "warning")
            return Theme.palette.warning
        return Theme.palette.textTertiary
    }

    // Debug values are strings most of the time, but the module also sends
    // structured ones (keys, records): render those as compact JSON.
    function asText(value) {
        if (value === undefined || value === null)
            return ""
        if (typeof value === "string")
            return value
        if (typeof value === "boolean")
            return value ? "Yes" : "No"
        return JSON.stringify(value)
    }

    function addRow(label, value, kind, tone, copyable) {
        rowsModel.append({
                             "label": label,
                             "value": value,
                             "kind": kind || "text",
                             "tone": tone || "neutral",
                             "copyable": copyable === true
                         })
    }

    // One row per value, so a node announcing three addresses shows three rows.
    function addAll(label, values) {
        const list = values || []
        for (let i = 0; i < list.length; i++) {
            const text = root.asText(list[i])
            if (text !== "")
                root.addRow(label, text, "mono")
        }
    }

    function countBy(list, key) {
        let count = 0
        for (let i = 0; i < list.length; i++) {
            if (list[i][key])
                count++
        }
        return count
    }

    function setInfo(info) {
        root.json = JSON.stringify(info, null, 2)
        rowsModel.clear()

        const nat = info.nat || {}
        const storage = info.storage || {}
        const nodes = (info.table && info.table.nodes) || []
        const connections = info.connections || []

        const reachability = nat.reachability || "Unknown"
        const portMapping = nat.portMapping || "none"

        root.addRow("Peer ID", root.asText(info.id), "mono", "neutral", true)
        root.addRow("Reachability", reachability, "tag",
                    reachability === "Reachable" ? "success"
                                                 : reachability === "NotReachable" ? "warning" : "neutral")
        root.addRow("Port mapping", portMapping, "tag",
                    portMapping === "none" ? "neutral" : "success")
        root.addRow("Relay running", root.asText(nat.relayRunning), "tag")
        root.addRow("DHT client mode", root.asText(nat.clientMode), "tag")
        root.addRow("Routing table", nodes.length + " known")
        root.addRow("Connections",
                    connections.length + " open / " + root.countBy(connections, "direct") + " direct")
        root.addRow("Storage version", root.backend.moduleVersion)

        root.addAll("Listen address", info.addrs)

        // Providers found by service discovery, keyed by protocol id.
        const services = info.serviceProviders || {}
        for (const serviceId in services) {
            const providers = services[serviceId] || []
            root.addRow("Providers " + serviceId, providers.length + " found")
            root.addAll("Provider " + serviceId, providers.map(provider => provider.peerId))
        }

        // Absent from the payload when the node has no such record or no mix.
        const identifiers = [["SPR", info.spr], ["libp2p public key", info.libp2pPubKey],
                             ["Mix public key", info.mixPubKey]]
        for (let i = 0; i < identifiers.length; i++) {
            const text = root.asText(identifiers[i][1])
            if (text !== "")
                root.addRow(identifiers[i][0], text, "mono", "neutral", true)
        }
    }

    contentItem: ColumnLayout {
        spacing: 0

        LogosText {
            Layout.fillWidth: true
            Layout.leftMargin: Theme.spacing.large
            Layout.rightMargin: Theme.spacing.large
            visible: !root.running
            text: "The node is stopped: these values are from its last run."
            font.pixelSize: Theme.typography.secondaryText
            color: Theme.palette.textSecondary
            wrapMode: Text.WordWrap
        }

        RowLayout {
            Layout.fillWidth: true
            Layout.leftMargin: Theme.spacing.large
            Layout.rightMargin: Theme.spacing.large
            Layout.topMargin: Theme.spacing.small
            Layout.bottomMargin: Theme.spacing.medium
            spacing: Theme.spacing.small

            LogosTabBar {
                id: viewTabs

                LogosTabButton {
                    objectName: "debugSummaryTab"
                    text: "Summary"
                }

                LogosTabButton {
                    objectName: "debugJsonTab"
                    text: "JSON"
                    enabled: root.json !== ""
                }
            }

            Item {
                Layout.fillWidth: true
            }

            LogosCopyButton {
                objectName: "debugJsonCopyButton"
                visible: root.showJson
                value: root.json
                size: 32
                iconSize: 16
                background: IconButtonBackground {}
            }
        }

        ScrollView {
            id: scroll

            Layout.fillWidth: true
            Layout.fillHeight: true
            Layout.preferredHeight: 520
            clip: true
            contentWidth: availableWidth
            ScrollBar.horizontal.policy: ScrollBar.AlwaysOff

            Item {
                width: scroll.availableWidth
                implicitHeight: card.implicitHeight + 2 * Theme.spacing.large

                Rectangle {
                    id: card
                    x: Theme.spacing.large
                    y: Theme.spacing.large
                    width: parent.width - 2 * Theme.spacing.large
                    implicitHeight: root.showJson ? jsonArea.implicitHeight
                                                  : Math.max(rows.implicitHeight + 2 * Theme.spacing.large, 80)
                    color: Theme.palette.backgroundSecondary
                    border.color: Theme.palette.borderSecondary
                    border.width: 1
                    radius: Theme.spacing.radiusLarge

                    LogosText {
                        anchors.centerIn: parent
                        width: Math.min(implicitWidth, parent.width - 2 * Theme.spacing.large)
                        horizontalAlignment: Text.AlignHCenter
                        wrapMode: Text.WordWrap
                        visible: rowsModel.count === 0
                        text: root.running ? "No debug info yet"
                                           : "Start the node to read its debug info"
                        color: Theme.palette.textSecondary
                    }

                    LogosTextArea {
                        id: jsonArea
                        objectName: "debugJsonArea"
                        width: parent.width
                        visible: root.showJson
                        readOnly: true
                        text: root.json
                        font.family: Theme.typography.mono
                        font.pixelSize: Theme.typography.secondaryText
                        wrapMode: Text.WrapAnywhere
                        background: Item {}
                    }

                    ColumnLayout {
                        id: rows
                        visible: !root.showJson
                        anchors.fill: parent
                        anchors.margins: Theme.spacing.large
                        spacing: Theme.spacing.tiny

                        Repeater {
                            model: rowsModel

                            LogosItemLayout {
                                id: row

                                required property int index
                                required property string label
                                required property string value
                                required property string kind
                                required property string tone
                                required property bool copyable

                                readonly property real valueWidth: Math.max(
                                    160, rows.width - 180 - 2 * spacing
                                    - (copyable ? copyButton.width + spacing : 0))

                                Layout.fillWidth: true
                                Layout.minimumHeight: 36
                                minimumContentWidth: 120
                                spacing: Theme.spacing.large

                                LogosText {
                                    text: row.label
                                    font.pixelSize: Theme.typography.secondaryText
                                    color: Theme.palette.textSecondary
                                    elide: Text.ElideRight
                                }

                                meta: [
                                    Item {
                                        Layout.fillWidth: true
                                        Layout.preferredWidth: row.valueWidth
                                        implicitHeight: row.kind === "tag" ? tag.implicitHeight
                                                                           : valueText.implicitHeight

                                        Rectangle {
                                            id: tag
                                            anchors.left: parent.left
                                            anchors.verticalCenter: parent.verticalCenter
                                            visible: row.kind === "tag"
                                            implicitWidth: tagText.implicitWidth + 2 * Theme.spacing.small
                                            implicitHeight: 22
                                            radius: height / 2
                                            color: "transparent"
                                            border.width: 1
                                            border.color: root.toneColor(row.tone)

                                            LogosText {
                                                id: tagText
                                                anchors.centerIn: parent
                                                text: row.value
                                                font.pixelSize: Theme.typography.secondaryText
                                                color: root.toneColor(row.tone)
                                            }
                                        }

                                        LogosText {
                                            id: valueText
                                            anchors.left: parent.left
                                            anchors.right: parent.right
                                            anchors.verticalCenter: parent.verticalCenter
                                            visible: row.kind !== "tag"
                                            text: row.value
                                            font.family: row.kind === "mono" ? "monospace"
                                                                             : Theme.typography.publicSans
                                            font.pixelSize: Theme.typography.secondaryText
                                            color: Theme.palette.text
                                            elide: Text.ElideMiddle
                                        }
                                    },

                                    LogosCopyButton {
                                        id: copyButton
                                        visible: row.copyable
                                        value: row.value
                                        size: 32
                                        iconSize: 16
                                        background: IconButtonBackground {}
                                    }
                                ]
                            }
                        }
                    }
                }
            }
        }
    }

    leftActions: LogosButton {
        radius: Theme.spacing.radiusLarge
        text: "Close"
        variant: LogosButton.Variant.Secondary
        onClicked: root.close()
    }

    rightActions: [
        LogosButton {
            objectName: "restartOnboardingButton"
            radius: Theme.spacing.radiusLarge
            text: "Restart onboarding"
            onClicked: {
                root.close()
                root.backend.restartOnboarding()
            }
        },

        LogosButton {
            radius: Theme.spacing.radiusLarge
            text: "Refresh"
            variant: LogosButton.Variant.Primary
            enabled: root.running
            onClicked: root.refresh()
        }
    ]
}
