import QtQuick
import QtQuick.Controls
import QtQuick.Layouts
import Logos.Theme
import Logos.Controls

// qmllint disable unqualified
// The node config in two tabs: the form, or the JSON edited directly. Shared by
// the settings popup and the advanced onboarding step, which supply the buttons.
ColumnLayout {
    id: root

    property var backend: MockBackend
    property string downloadFolderPath: ""
    property bool onboarding: false
    // The height of the form and of the JSON, margins included.
    required property real viewHeight

    signal folderPathChanged(string path)
    signal saved(bool restartNeeded)

    readonly property bool showJson: viewTabs.currentIndex === 1
    readonly property bool valid: root.showJson ? editor.isValid : form.valid
    // The state of the form, whatever the tab.
    readonly property bool formDirty: form.dirty
    readonly property bool formRestartRequired: form.restartRequired

    // The JSON as opened or saved.
    property string savedJson: ""
    readonly property bool jsonEdited: root.showJson && editor.text !== root.savedJson

    spacing: 0

    function load() {
        viewTabs.currentIndex = 0
        form.load()
    }

    // Saves the tab that is shown.
    function save() {
        if (!root.showJson) {
            form.save()
            return
        }

        root.backend.updateUserConfig(editor.text)
        root.savedJson = editor.text
        form.applyConfig(editor.text)
        root.saved(true)
    }

    ConfirmPopup {
        id: discardPopup
        objectName: "discardPopup"

        title: "Discard the changes"
        detail: "The changes made in the JSON are not saved. Going back to the form discards them."
        confirmText: "Discard"
        canConfirm: true
        onConfirmed: viewTabs.currentIndex = 0
    }

    LogosTabBar {
        id: viewTabs

        Layout.leftMargin: Theme.spacing.large

        onCurrentIndexChanged: {
            if (currentIndex === 1) {
                root.savedJson = JSON.stringify(form.buildConfig(), null, 2)
                editor.load(root.savedJson)
            }
        }

        LogosTabButton {
            objectName: "configFormTab"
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
            objectName: "configJsonTab"
            text: "JSON"
            enabled: form.loadedOnce
        }
    }

    JsonEditor {
        id: editor
        objectName: "jsonEditor"

        visible: root.showJson
        Layout.fillWidth: true
        Layout.fillHeight: true
        Layout.preferredHeight: root.viewHeight - 2 * Theme.spacing.large
        Layout.margins: Theme.spacing.large
    }

    SettingsForm {
        id: form

        visible: !root.showJson
        Layout.fillWidth: true
        Layout.fillHeight: true
        Layout.preferredHeight: root.viewHeight

        backend: root.backend
        downloadFolderPath: root.downloadFolderPath
        onboarding: root.onboarding

        onFolderPathChanged: function (path) {
            root.folderPathChanged(path)
        }
        onSaved: function (restartNeeded) {
            root.saved(restartNeeded)
        }
    }
}
