import QtQuick
import QtQuick.Layouts
import Logos.Theme
import Logos.Controls
import Logos.Layouts
import "Utils.js" as Utils

LogosFrame {
    id: root

    backgroundColor: Theme.palette.backgroundSecondary
    borderColor: "transparent"
    radius: Theme.spacing.radiusLarge

    implicitWidth: 500
    implicitHeight: 500

    property var backend: MockBackend
    property double total: 0
    property double used: 0
    property double prevUsed: -1 // tracks last known used to detect upload deltas

    readonly property real fraction: root.total > 0 ? Math.min(
                                                          root.used / root.total,
                                                          1.0) : 0

    function refreshSpace() {
        let space = root.backend.space()
        root.total = space.total
        root.used = space.used
    }

    Connections {
        target: root.backend

        function onSpaceUpdated(total, used) {
            // Detect upload activity from growing used-space
            if (root._prevUsed >= 0) {
                var delta = used - root._prevUsed
                if (delta > 0)
                    activityGraph.addActivity(delta)
            }
            root.prevUsed = used
            root.total = total
            root.used = used
        }

        function onDownloadChunk(len) {
            activityGraph.addActivity(len)
        }

        function onUploadChunk(len) {
            activityGraph.addActivity(len)
        }
    }

    ColumnLayout {
        anchors.top: parent.top
        anchors.left: parent.left
        anchors.right: parent.right
        anchors.bottom: bottomTitle.top
        spacing: Theme.spacing.medium

        LogosItemLayout {
            id: diskHeader

            Layout.fillWidth: true
            Layout.alignment: Qt.AlignTop
            minimumContentWidth: 150

            ColumnLayout {
                id: titleBlock

                Layout.maximumWidth: Number.POSITIVE_INFINITY

                LogosText {
                    text: "Logos Storage"
                    font.pixelSize: Theme.typography.panelTitleText
                    color: Theme.palette.textMuted
                }

                VaultText {}
            }

            meta: Item {
                implicitWidth: spaceBlock.implicitWidth
                implicitHeight: diskHeader.wrapped ? spaceBlock.implicitHeight
                                                     : Math.max(spaceBlock.implicitHeight, titleBlock.implicitHeight)

                ColumnLayout {
                    id: spaceBlock

                    anchors.left: parent.left
                    anchors.right: parent.right
                    anchors.top: parent.top

                    RowLayout {
                        Layout.alignment: Qt.AlignTop
                        spacing: Theme.spacing.small

                        LogosText {
                            text: Utils.formatBytes(root.used)
                            font.pixelSize: Theme.typography.panelTitleText
                            color: Theme.palette.text
                        }

                        LogosText {
                            text: " / " + Utils.formatBytes(root.total)
                            font.pixelSize: Theme.typography.panelTitleText
                            color: Theme.palette.textMuted
                        }

                        Image {
                            Layout.preferredWidth: 28
                            Layout.preferredHeight: 28
                            source: Qt.resolvedUrl("assets/hard-drive-2-line.svg")
                            sourceSize: Qt.size(64, 64)
                            fillMode: Image.PreserveAspectFit
                        }
                    }

                    LogosText {
                        text: "Total space available"
                        font.pixelSize: Theme.typography.secondaryText
                        color: Theme.palette.textSecondary
                        font.family: Theme.typography.mono
                    }
                }
            }
        }

        Rectangle {
            Layout.fillWidth: true
            Layout.preferredHeight: 1
            color: Theme.palette.textTertiary
            opacity: 0.2
        }

        Rectangle {
            Layout.fillWidth: true
            Layout.preferredHeight: 120
            color: Theme.palette.backgroundBlack

            Rectangle {
                anchors.left: parent.left
                anchors.right: parent.right
                anchors.verticalCenter: parent.verticalCenter
                height: 40
                color: Theme.palette.borderSubtle

                Rectangle {
                    width: parent.width * root.fraction + 10
                    height: parent.height
                    radius: parent.radius
                    color: Theme.palette.accentOrange

                    Behavior on width {
                        NumberAnimation {
                            duration: 300
                            easing.type: Easing.OutCubic
                        }
                    }
                }
            }
        }

        // Legend
        Flow {
            Layout.fillWidth: true
            Layout.fillHeight: false
            Layout.alignment: Qt.AlignTop
            spacing: Theme.spacing.medium

            // Utilized
            RowLayout {
                spacing: Theme.spacing.tiny
                Rectangle {
                    Layout.preferredWidth: 8
                    Layout.preferredHeight: 8
                    radius: Theme.spacing.radiusSmall
                    color: Theme.palette.accentOrange
                    Layout.alignment: Qt.AlignVCenter
                }
                LogosText {
                    text: Utils.formatBytes(root.used) + " Utilized"
                    font.pixelSize: Theme.typography.secondaryText
                    font.family: Theme.typography.mono
                    color: Theme.palette.textSecondary
                }
            }

            // Free
            RowLayout {
                spacing: Theme.spacing.tiny
                Rectangle {
                    Layout.preferredWidth: 8
                    Layout.preferredHeight: 8
                    radius: Theme.spacing.radiusSmall
                    color: Theme.palette.backgroundSecondary
                    Layout.alignment: Qt.AlignVCenter
                }
                LogosText {
                    text: Utils.formatBytes(root.total - root.used) + " Free"
                    font.pixelSize: Theme.typography.secondaryText
                    font.family: Theme.typography.mono
                    color: Theme.palette.textMuted
                }
            }
        }

        // ── Disk activity graph (ECG-style) ──────────────────────────────────
        Rectangle {
            Layout.fillWidth: true
            Layout.preferredHeight: 90
            color: Theme.palette.backgroundBlack
            radius: Theme.spacing.radiusSmall

            DiskActivityGraph {
                id: activityGraph
                anchors.fill: parent
                anchors.margins: Theme.spacing.small
                lineColor: Theme.palette.primary
            }

            LogosText {
                anchors.bottom: parent.bottom
                anchors.left: parent.left
                anchors.bottomMargin: Theme.spacing.small
                anchors.leftMargin: Theme.spacing.small
                text: "Disk Utilization Rate"
                font.pixelSize: Theme.typography.secondaryText
                color: Theme.palette.textSecondary
                font.family: Theme.typography.mono
            }
        }
    }

    BottomTitle {
        id: bottomTitle
        anchors.left: parent.left
        anchors.right: parent.right
        anchors.bottom: parent.bottom
        title: "Storage"
    }
}
