import QtQuick
import QtQuick.Controls
import Logos.Theme
import Logos.Controls

// JSON editor of the node config, with live validation.
// Usage:
//   JsonEditor {
//       id: editor
//       Layout.fillWidth: true
//       Layout.fillHeight: true
//   }
//   // Load content (e.g. when a popup opens):
//   editor.load(backend.defaultConfigJson || "{}")
//   // Read back:
//   editor.text      // current text
//   editor.isValid   // false when the text is not a JSON object, or a key has the wrong type
LogosFrame {
    id: root

    property alias text: jsonArea.text
    property bool isValid: true

    Component.onCompleted: root.validate()

    backgroundColor: Theme.palette.backgroundElevated
    radius: Theme.spacing.radiusLarge
    borderColor: root.isValid ? Theme.palette.borderSecondary : Theme.palette.error
    // The editor fills the frame; the inner ScrollView keeps its own inset.
    padding: 0

    function load(_text) {
        text = _text
    }

    function validate() {
        try {
            isValid = root.isConfig(JSON.parse(jsonArea.text))
        } catch (e) {
            isValid = false
        }
    }

    // Checks the keys that SettingsForm reads. A missing key is valid.
    function isConfig(config) {
        if (config === null || typeof config !== "object" || Array.isArray(config)) {
            return false
        }

        return hasType(config["data-dir"], "string")
            && hasType(config["log-file"], "string")
            && hasType(config["log-level"], "string")
            && hasType(config["nat"], "string")
            && hasType(config["nat-schedule-interval"], "string")
            && hasType(config["network"], "string")
            && hasType(config["config-version"], "number")
            && hasType(config["listen-port"], "number")
            && hasType(config["storage-quota"], "number")
            && hasType(config["mix-enabled"], "boolean")
    }

    function hasType(value, type) {
        return value === undefined || typeof value === type
    }

    LogosScrollView {
        anchors.fill: parent
        anchors.margins: Theme.spacing.tiny

        LogosTextArea {
            id: jsonArea
            font.family: Theme.typography.mono
            font.pixelSize: Theme.typography.secondaryText
            wrapMode: Text.WrapAnywhere
            background: Item {}
            onTextChanged: root.validate()
        }
    }
}
