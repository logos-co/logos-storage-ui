import QtQuick
import QtQuick.Controls
import QtQuick.Layouts
import Logos.Theme
import Logos.Controls

// qmllint disable unqualified
// Ask the user to confirm an action, on a file or not.
LogosDialog {
    id: root

    property string confirmText: ""
    // False once the action can't run anymore.
    property bool canConfirm: false

    property string filename: ""
    // The file in the download folder, or "" when there is none.
    property string filePath: ""
    property string detail: ""

    signal confirmed

    parent: Overlay.overlay
    preferredWidth: 560
    // Takes the keyboard on open: Escape closes it.
    focus: true
    closePolicy: Popup.CloseOnEscape
    backgroundColor: Theme.palette.background
    borderColor: Theme.palette.borderSecondary

    body: ColumnLayout {
        spacing: Theme.spacing.medium

        LogosText {
            Layout.fillWidth: true
            visible: root.filename.length > 0
            text: root.filename
            textFormat: Text.PlainText
            font.pixelSize: Theme.typography.secondaryText
            color: Theme.palette.textSecondary
            elide: Text.ElideMiddle
        }

        LogosText {
            Layout.fillWidth: true
            text: root.detail
            font.pixelSize: Theme.typography.secondaryText
            color: Theme.palette.textSecondary
            wrapMode: Text.WordWrap
        }

        LogosText {
            Layout.fillWidth: true
            visible: root.filePath.length > 0
            text: root.filePath
            textFormat: Text.PlainText
            font.pixelSize: Theme.typography.secondaryText
            color: Theme.palette.text
            wrapMode: Text.WrapAnywhere
        }
    }

    leftActions: LogosButton {
        objectName: root.objectName + "CancelButton"
        radius: Theme.spacing.radiusLarge
        text: "Cancel"
        variant: LogosButton.Variant.Secondary
        onClicked: root.close()
    }

    rightActions: LogosButton {
        objectName: root.objectName + "ConfirmButton"
        radius: Theme.spacing.radiusLarge
        text: root.confirmText
        variant: LogosButton.Variant.Primary
        enabled: root.canConfirm
        onClicked: {
            root.confirmed()
            root.close()
        }
    }
}
