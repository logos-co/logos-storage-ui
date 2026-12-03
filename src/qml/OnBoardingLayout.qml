import QtQuick
import QtQuick.Layouts
import Logos.Theme
import Logos.Controls

// An onboarding step over the backdrop: the header and the step's content
// scroll, at most 830 wide and centred within the page margins, and the
// step's buttons (footer) stay at the bottom.
Rectangle {
    id: root

    property var backend: MockBackend
    // The content fills the height above the buttons, for a form that scrolls itself.
    property bool fillHeight: false

    default property alias content: column.data
    property alias footer: footerColumn.data

    readonly property real margin: Theme.pageMargin(width)
    readonly property real stepWidth: Math.min(830, width - 2 * margin)

    implicitWidth: 1200
    implicitHeight: 600

    Image {
        id: bgImage
        anchors.fill: parent
        source: "assets/bg.png"
        fillMode: Image.PreserveAspectCrop
    }

    ColumnLayout {
        anchors.fill: parent
        spacing: 0

        LogosScrollView {
            id: scroll
            objectName: "onboardingScroll"
            Layout.fillWidth: true
            Layout.fillHeight: true
            contentWidth: availableWidth
            contentHeight: page.height

            ColumnLayout {
                id: page

                width: scroll.availableWidth
                height: Math.max(scroll.availableHeight, implicitHeight)
                spacing: 0

                ColumnLayout {
                    id: column

                    Layout.preferredWidth: root.stepWidth
                    Layout.maximumWidth: root.stepWidth
                    Layout.alignment: Qt.AlignHCenter | Qt.AlignTop
                    Layout.topMargin: root.margin
                    Layout.bottomMargin: Theme.spacing.medium
                    Layout.fillHeight: root.fillHeight
                    spacing: Theme.spacing.medium

                    OnBoardingHeader {
                        backend: root.backend
                    }
                }

                Item {
                    Layout.fillHeight: !root.fillHeight
                }
            }
        }

        ColumnLayout {
            id: footerColumn
            objectName: "onboardingFooter"

            Layout.preferredWidth: root.stepWidth
            Layout.maximumWidth: root.stepWidth
            Layout.alignment: Qt.AlignHCenter
            Layout.topMargin: Theme.spacing.medium
            Layout.bottomMargin: root.margin
        }
    }
}
