import QtQuick
import QtQuick.Controls
import QtQuick.Layouts
import Logos.Theme
import Logos.Controls

OnBoardingLayout {
    id: root

    signal back
    signal completed

    fillHeight: true

    ColumnLayout {
        Layout.fillWidth: true
        Layout.fillHeight: false
        spacing: 0

        LogosText {
            Layout.fillWidth: true
            text: "Advanced Configuration"
            font.pixelSize: Theme.typography.titleText
            font.weight: Font.Bold
            wrapMode: Text.WordWrap
        }

        LogosText {
            Layout.fillWidth: true
            text: "Review the node configuration below, then click Validate."
            font.pixelSize: Theme.typography.panelTitleText
            wrapMode: Text.WordWrap
        }
    }

    ConfigEditor {
        id: configEditor

        Layout.fillWidth: true
        Layout.fillHeight: true
        // The editor insets its content: line it up with the title and the buttons.
        Layout.leftMargin: -Theme.spacing.large
        Layout.rightMargin: -Theme.spacing.large
        spacing: Theme.spacing.medium
        viewHeight: 200

        backend: root.backend
        onboarding: true

        Component.onCompleted: configEditor.load()
    }

    footer: LogosButtonRow {
        Layout.fillWidth: true

        leftActions: LogosButton {
            radius: Theme.spacing.radiusLarge
            text: "Back"
            onClicked: root.back()
        }

        rightActions: LogosButton {
            objectName: "validateButton"
            radius: Theme.spacing.radiusLarge
            text: "Validate"
            variant: LogosButton.Variant.Primary
            enabled: configEditor.valid
            onClicked: {
                configEditor.save()
                root.completed()
            }
        }
    }
}
