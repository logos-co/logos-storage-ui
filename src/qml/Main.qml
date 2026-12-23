import QtQuick
import QtQuick.Controls
import QtQuick.Layouts
import QtCore
import Logos.Theme
import Logos.Controls
import Logos.StorageBackend 1.0

// Application flow overview:
// On startup, an empty screen is shown until the storage replica is
// valid (logos.viewModuleReadyChanged): the settings are in the backend's folder.
// The storageComponent then opens if onboarding is already complete, the
// onboarding screen if not.
// Onboarding offers two choices, both ending on the download folder step,
// which marks onboarding as complete and hands over to the storageComponent:
//   1. Guided   : the node runs on the default configuration.
//   2. Advanced : the user reviews the node configuration first.
Item {
    id: root
    objectName: "storageRoot"
    implicitWidth: 800
    implicitHeight: 600
    Layout.fillWidth: true
    Layout.fillHeight: true

    QtObject {
        id: d
        readonly property var backend: typeof logos !== "undefined" && logos ? logos.module(mod) : null
        readonly property string mod: "storage_ui"

        // A stop that fails never emits stopCompleted, so a handler connected
        // for the occasion would outlive it and hijack the user's next stop.
        property bool awaitingOnboardingRestart: false
    }

    Connections {
        target: typeof logos !== "undefined" && logos ? logos : null
        ignoreUnknownSignals: true

        // When the onboarding is completed, the storeComponent
        // replaces the stackView item immediatly and starts the node.
        function onViewModuleReadyChanged(moduleName, ready) {
            const isStorageUi = moduleName === d.mod
            if (!isStorageUi || !ready || !d.backend) {
                return
            }

            // Update the settings location to use the persistence folder
            settings.location = d.backend.settingsLocation

            if (settings.onboardingCompleted) {
                stackView.replace(storageComponent, StackView.Immediate)
            } else if (stackView.currentItem.objectName === "loadingScreen") {
                stackView.replace(modeSelectorComponent, StackView.Immediate)
            }
        }
    }

    Connections {
        target: d.backend
        ignoreUnknownSignals: true

        // If there is any error, display it in a toast view
        function onError(message) {
            d.awaitingOnboardingRestart = false
            errorToast.show("Error", message)
        }

        function onOnboardingRestarted() {
            settings.onboardingCompleted = false
            d.awaitingOnboardingRestart = true
            d.backend.stop()
        }

        function onStopCompleted() {
            if (!d.awaitingOnboardingRestart)
                return
            d.awaitingOnboardingRestart = false
            stackView.replace(modeSelectorComponent, StackView.Immediate)
        }
    }

    Settings {
        id: settings
        category: "Storage"

        property bool onboardingCompleted: false
        property string downloadFolderPath: StandardPaths.writableLocation(StandardPaths.HomeLocation).toString()
    }

    // Opaque themed backdrop so the bare (white) window is never visible behind
    // the StackView during startup transitions.
    Rectangle {
        anchors.fill: parent
        color: Theme.palette.background
    }

    StackView {
        id: stackView
        anchors.fill: parent
        initialItem: loadingComponent
    }

    Component {
        id: loadingComponent

        Rectangle {
            objectName: "loadingScreen"
            color: Theme.palette.background
        }
    }

    Component {
        id: modeSelectorComponent

        ModeSelector {
            backend: d.backend

            onCompleted: function (isGuide) {
                if (isGuide) {
                    // Guided setup: the node runs on the default configuration.
                    d.backend.updateUserConfig(d.backend.defaultConfigJson)
                    stackView.push(downloadFolderComponent)
                } else {
                    stackView.push(advancedSetupComponent)
                }
            }
        }
    }

    Component {
        id: advancedSetupComponent

        AdvancedSetup {
            backend: d.backend

            onBack: stackView.pop()

            onCompleted: function () {
                stackView.push(downloadFolderComponent)
            }
        }
    }

    Component {
        id: storageComponent

        StorageView {
            backend: d.backend
            downloadFolderPath: settings.downloadFolderPath
            onFolderPathChanged: function(path) {
                settings.downloadFolderPath = path
            }
        }
    }

    Component {
        id: downloadFolderComponent

        DownloadFolder {
            backend: d.backend

            onBack: {
                stackView.pop()
            }

            onNext: {
                settings.downloadFolderPath = downloadFolder.toString()
                settings.onboardingCompleted = true
                stackView.replace(storageComponent, StackView.Immediate)
            }
        }
    }

    LogosToast {
        id: errorToast
        objectName: "errorToast"
        width: Math.min(500, parent.width - 2 * Theme.pageMargin(parent.width))
        anchors.horizontalCenter: parent.horizontalCenter
        anchors.bottom: parent.bottom
        anchors.bottomMargin: Theme.spacing.medium
        severity: LogosNotice.Error
        duration: 0
    }
}
