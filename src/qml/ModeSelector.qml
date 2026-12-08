import QtQuick
import QtQuick.Layouts
import Logos.Theme
import Logos.Controls
import Logos.Layouts

OnBoardingLayout {
    id: root

    signal completed(bool isGuide)

    property int selectedMode: 0

    // The guided path writes defaultConfigJson, which stays empty until the
    // replica has synced.
    readonly property bool backendReady: !!(root.backend && root.backend.defaultConfigJson)

    ColumnLayout {
        Layout.fillWidth: true
        spacing: 0

        LogosText {
            Layout.fillWidth: true
            text: "Network Configuration"
            font.pixelSize: Theme.typography.titleText
            font.weight: Font.Bold
            wrapMode: Text.WordWrap
        }

        LogosText {
            Layout.fillWidth: true
            text: "How would you like to set up your node?"
            font.pixelSize: Theme.typography.panelTitleText
            wrapMode: Text.WordWrap
        }
    }

    Item {
        Layout.preferredHeight: Theme.spacing.medium
    }

    LogosCardGrid {
        id: cards

        Layout.fillWidth: true
        minimumCellWidth: 240
        spacing: Theme.spacing.medium

        OnBoardingCard {
            objectName: "guidedCard"
            stacked: cards.columns === 1
            title: "Guided"
            description: "Step-by-step guided wizard to setup your node with the appropriate settings."
            icon: GuideIcon {}
            selected: root.selectedMode == 0
            onCardSelected: root.selectedMode = 0
        }

        OnBoardingCard {
            objectName: "advancedCard"
            stacked: cards.columns === 1
            title: "Advanced"
            description: "Manual JSON configuration for experienced users."
            icon: AdvancedIcon {}
            selected: root.selectedMode == 1
            onCardSelected: root.selectedMode = 1
        }
    }

    ColumnLayout {
        Layout.fillWidth: true

        LogosText {
            text: "Logos Storage is a decentralised data storage protocol, created so the world community can preserve its most important knowledge without risk of censorship."
            font.pixelSize: Theme.typography.secondaryText
            font.family: Theme.typography.mono
            color: Theme.palette.textMuted
            Layout.fillWidth: true
            Layout.maximumWidth: 400
            wrapMode: Text.WordWrap
        }

        LogosText {
            text: "Legal Disclaimer"
            font.pixelSize: Theme.typography.secondaryText
            color: Theme.palette.primary
            font.family: Theme.typography.mono
        }
    }

    footer: LogosButtonRow {
        Layout.fillWidth: true

        rightActions: LogosButton {
            radius: Theme.spacing.radiusLarge
            enabled: root.backendReady
            text: "Continue"
            variant: LogosButton.Variant.Primary
            onClicked: root.completed(root.selectedMode === 0)
        }
    }
}
