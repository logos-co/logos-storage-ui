import QtQuick
import QtQuick.Layouts
import Logos.Theme
import Logos.Controls
import Logos.Layouts

// One setting: title and description on the left, the control(s) declared as
// children on the right. Too narrow for both, the controls go under, full width.
Item {
    id: root

    property string title: ""
    property string description: ""
    property int controlWidth: 240

    default property alias content: holder.data

    Layout.fillWidth: true
    implicitHeight: row.implicitHeight

    LogosItemLayout {
        id: row

        width: parent.width
        minimumContentWidth: 200
        spacing: Theme.spacing.large

        ColumnLayout {
            spacing: 2

            LogosText {
                Layout.fillWidth: true
                text: root.title
                font.pixelSize: Theme.typography.primaryText
                font.weight: Theme.typography.weightMedium
                color: Theme.palette.text
                wrapMode: Text.WordWrap
            }

            LogosText {
                Layout.fillWidth: true
                visible: root.description.length > 0
                text: root.description
                font.pixelSize: Theme.typography.secondaryText
                color: Theme.palette.textSecondary
                wrapMode: Text.WordWrap
            }
        }

        meta: RowLayout {
            id: holder

            Layout.preferredWidth: root.controlWidth
            Layout.fillWidth: true
            spacing: Theme.spacing.small
        }
    }
}
