import QtQuick
import Logos.StorageBackend 1.0

QtObject {
    id: root

    property var backend: MockBackend
    property bool blinkOn: true
    readonly property bool discovering: root.discoveryTimer.running
    readonly property int checkIntervalMs: root.discovering ? 5000 : 30000

    // AutoNAT verdict on the running node: "Reachable", "Relayed",
    // "NotReachable" or "Unknown" while it has no answer yet.
    readonly property string reachability: root.backend ? root.backend.natReachability : "Unknown"

    // 600 ms blink toggle
    property Timer blinkTimer: Timer {
        interval: 600
        repeat: true
        running: true
        onTriggered: root.blinkOn = !root.blinkOn
    }

    // The first minute of the node, or less when it finds more than 10 peers
    property Timer discoveryTimer: Timer {
        interval: 60000
        running: root.checkTimer.running
    }

    property Connections peersConnection: Connections {
        target: root.backend

        function onPeersUpdated(peers) {
            if (peers > 10) {
                root.discoveryTimer.stop()
            }
        }
    }

    // Peers and reachability refresh while running
    property Timer checkTimer: Timer {
        interval: root.checkIntervalMs
        repeat: true
        running: root.backend !== null && root.backend.status === StorageBackend.Running
        triggeredOnStart: true
        onTriggered: function () {
            if (root.backend) {
                root.backend.refreshNodeStatus()
            }
        }
    }
}
