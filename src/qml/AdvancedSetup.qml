import QtQuick
import QtQuick.Controls
import QtQuick.Layouts
import Logos.Theme
import Logos.Controls

OnBoardingLayout {
    id: root

    signal back
    signal completed

    // The config as JSON, edited in place of the form.
    readonly property bool showJson: viewTabs.currentIndex === 1
    // The JSON as opened.
    property string openedJson: ""
    readonly property bool jsonEdited: root.showJson && editor.text !== root.openedJson

    fillHeight: true

    ConfirmPopup {
        id: discardPopup
        objectName: "onboardingDiscardPopup"

        title: "Discard the changes"
        detail: "Going back to the form discards the changes made in the JSON."
        confirmText: "Discard"
        canConfirm: true
        onConfirmed: viewTabs.currentIndex = 0
    }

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

    LogosTabBar {
        id: viewTabs

        onCurrentIndexChanged: {
            if (currentIndex === 1) {
                root.openedJson = JSON.stringify(form.buildConfig(), null, 2)
                editor.load(root.openedJson)
            }
        }

        LogosTabButton {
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
            objectName: "onboardingJsonTab"
            text: "JSON"
        }
    }

    JsonEditor {
        id: editor
        objectName: "onboardingJsonEditor"

        visible: root.showJson
        Layout.fillWidth: true
        Layout.fillHeight: true
        // As high as the form, margins included.
        Layout.minimumHeight: 200 - 2 * Theme.spacing.large
        Layout.preferredHeight: 200 - 2 * Theme.spacing.large
        Layout.topMargin: Theme.spacing.large
        Layout.bottomMargin: Theme.spacing.large
    }

    SettingsForm {
        id: form
        objectName: "configEditor"

        visible: !root.showJson
        Layout.fillWidth: true
        Layout.fillHeight: true
        Layout.minimumHeight: 200
        Layout.preferredHeight: 200
        // The form insets its cards: line them up with the tabs and the buttons.
        Layout.leftMargin: -Theme.spacing.large
        Layout.rightMargin: -Theme.spacing.large

        backend: root.backend
        onboarding: true

        Component.onCompleted: form.load()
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
            enabled: root.showJson ? editor.isValid : form.valid
            onClicked: {
                if (root.showJson) {
                    root.backend.updateUserConfig(editor.text)
                } else {
                    form.save()
                }
                root.completed()
            }
        }
    }
}
