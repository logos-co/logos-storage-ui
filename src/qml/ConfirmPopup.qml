import QtQuick
import QtQuick.Controls
import QtQuick.Layouts
import Logos.Theme
import Logos.Controls

// qmllint disable unqualified
// Ask the user to confirm an action on a file.
Popup {
    id: root

    property string title: ""
    property string message: ""
    property string confirmText: ""
    // False once the action can't run anymore.
    property bool canConfirm: false

    property string filename: ""
    // The file in the download folder, or "" when there is none.
    property string filePath: ""

    signal confirmed

    modal: true
    // Takes the keyboard on open: Escape closes it.
    focus: true
    padding: 0
    closePolicy: Popup.CloseOnEscape
    anchors.centerIn: Overlay.overlay
    width: Math.min(560, Overlay.overlay ? Overlay.overlay.width - 48 : 560)

    background: Rectangle {
        color: Theme.palette.background
        border.color: Theme.palette.borderSecondary
        border.width: 1
        radius: Theme.spacing.radiusXlarge
    }

    contentItem: ColumnLayout {
        spacing: 0

        ColumnLayout {
            Layout.fillWidth: true
            Layout.margins: Theme.spacing.large
            spacing: 2

            LogosText {
                text: root.title
                font.pixelSize: Theme.typography.titleText
                color: Theme.palette.text
            }

            LogosText {
                Layout.fillWidth: true
                text: root.filename
                textFormat: Text.PlainText
                font.pixelSize: Theme.typography.secondaryText
                color: Theme.palette.textSecondary
                elide: Text.ElideMiddle
            }
        }

        Rectangle {
            Layout.fillWidth: true
            Layout.preferredHeight: 1
            color: Theme.palette.borderSecondary
        }

        ColumnLayout {
            Layout.fillWidth: true
            Layout.margins: Theme.spacing.large
            spacing: Theme.spacing.medium

            LogosText {
                Layout.fillWidth: true
                text: root.message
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

            RowLayout {
                Layout.alignment: Qt.AlignRight
                spacing: Theme.spacing.medium

                LogosButton {
                    objectName: root.objectName + "CancelButton"
                    radius: Theme.spacing.radiusLarge
                    text: "Cancel"
                    implicitWidth: 120
                    implicitHeight: 42
                    variant: LogosButton.Variant.Secondary
                    onClicked: root.close()
                }

                LogosButton {
                    objectName: root.objectName + "ConfirmButton"
                    radius: Theme.spacing.radiusLarge
                    text: root.confirmText
                    implicitWidth: 120
                    implicitHeight: 42
                    variant: LogosButton.Variant.Primary
                    enabled: root.canConfirm
                    onClicked: {
                        root.confirmed()
                        root.close()
                    }
                }
            }
        }
    }
}
