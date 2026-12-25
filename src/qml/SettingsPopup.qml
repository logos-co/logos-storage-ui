import QtQuick
import QtQuick.Controls
import QtQuick.Layouts
import Logos.Theme
import Logos.Controls

// qmllint disable unqualified
// Chrome around SettingsForm: title, close, and the save bar that stays put
// while the form scrolls.
LogosDialog {
    id: root

    objectName: "settingsPopup"

    property var backend: MockBackend
    property string downloadFolderPath: ""

    signal folderPathChanged(string path)

    // Saved, waiting for the restart that makes the node read the new values.
    property bool restartPending: false

    // The config as JSON, edited in place of the form.
    readonly property bool showJson: viewTabs.currentIndex === 1
    // The JSON as opened or saved.
    property string savedJson: ""
    readonly property bool jsonEdited: root.showJson && editor.text !== root.savedJson

    parent: Overlay.overlay
    preferredWidth: 920
    padding: 0
    closePolicy: Popup.CloseOnEscape
    backgroundColor: Theme.palette.background
    borderColor: Theme.palette.borderSecondary
    title: "Settings"

    onOpened: {
        viewTabs.currentIndex = 0
        form.load()
    }

    function saveJson() {
        root.backend.updateUserConfig(editor.text)
        root.savedJson = editor.text
        root.restartPending = true
        form.load()
    }

    ConfirmPopup {
        id: discardPopup
        objectName: "settingsDiscardPopup"

        title: "Discard the changes"
        detail: "The changes made in the JSON are not saved. Going back to the form discards them."
        confirmText: "Discard"
        canConfirm: true
        onConfirmed: viewTabs.currentIndex = 0
    }

    Connections {
        target: root.backend
        ignoreUnknownSignals: true

        function onStartCompleted() {
            root.restartPending = false
        }
    }

    contentItem: ColumnLayout {
        spacing: 0

        LogosText {
            Layout.fillWidth: true
            Layout.leftMargin: Theme.spacing.large
            Layout.rightMargin: Theme.spacing.large
            text: "Most changes take effect the next time the node starts."
            font.pixelSize: Theme.typography.secondaryText
            color: Theme.palette.textSecondary
            wrapMode: Text.WordWrap
        }

        LogosTabBar {
            id: viewTabs

            Layout.leftMargin: Theme.spacing.large
            Layout.topMargin: Theme.spacing.small

            onCurrentIndexChanged: {
                if (currentIndex === 1) {
                    root.savedJson = JSON.stringify(form.buildConfig(), null, 2)
                    editor.load(root.savedJson)
                }
            }

            LogosTabButton {
                objectName: "settingsFormTab"
                text: "Form"

                // Takes the click while there are changes to lose.
                MouseArea {
                    anchors.fill: parent
                    z: 1
                    enabled: root.jsonEdited
                    onClicked: discardPopup.open()
                }
            }

            LogosTabButton {
                objectName: "settingsJsonTab"
                text: "JSON"
                enabled: form.loadedOnce
            }
        }

        JsonEditor {
            id: editor
            objectName: "settingsJsonEditor"

            visible: root.showJson
            Layout.fillWidth: true
            Layout.fillHeight: true
            // As high as the form, margins included.
            Layout.preferredHeight: 520 - 2 * Theme.spacing.large
            Layout.margins: Theme.spacing.large
        }

        SettingsForm {
            id: form

            visible: !root.showJson
            Layout.fillWidth: true
            Layout.fillHeight: true
            Layout.preferredHeight: 520

            backend: root.backend
            downloadFolderPath: root.downloadFolderPath

            onFolderPathChanged: function (path) {
                root.folderPathChanged(path)
            }
            onSaved: function (restartNeeded) {
                if (restartNeeded)
                    root.restartPending = true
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
        LogosText {
            objectName: "restartPendingNotice"
            visible: root.restartPending
            text: "Saved. Restart the node to apply and save to disk."
            font.pixelSize: Theme.typography.secondaryText
            color: Theme.palette.warning
            wrapMode: Text.WordWrap
        },

        LogosText {
            objectName: "unsavedNotice"
            visible: form.dirty && !root.restartPending
            text: form.restartRequired ? "Unsaved changes — the node must restart to apply them."
                                       : "Unsaved changes"
            font.pixelSize: Theme.typography.secondaryText
            color: form.restartRequired ? Theme.palette.warning : Theme.palette.textSecondary
            wrapMode: Text.WordWrap
        },

        LogosButton {
            radius: Theme.spacing.radiusLarge
            objectName: "saveButton"
            text: "Save"
            variant: LogosButton.Variant.Primary
            enabled: root.showJson ? editor.isValid : form.dirty && form.valid
            onClicked: root.showJson ? root.saveJson() : form.save()
        }
    ]
}
