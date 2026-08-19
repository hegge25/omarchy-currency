import Quickshell
import Quickshell.Io
import Quickshell.Wayland
import QtQuick
import qs.Commons
import qs.Ui
import "Convert.js" as Convert

Item {
  id: root

  property var shell: null
  property var manifest: null

  // Where an unqualified query lands, and what a DKK amount converts into.
  readonly property string defaultTo: "DKK"
  readonly property string defaultFrom: "USD"

  readonly property string cachePath: Quickshell.env("HOME") + "/.cache/omarchy/currency-rates.json"
  readonly property string ratesUrl: "https://api.frankfurter.dev/v1/latest?base=EUR"
  readonly property int refreshIntervalMs: 30 * 60 * 1000

  property bool opened: false
  property string filterText: ""
  property var rates: ({})
  property double lastFetchMs: 0

  // Shares the [menu] surface tokens, so any theme that styles the launcher
  // styles this bar too.
  property color background: Color.menu.background
  property color foreground: Color.menu.text
  property color accent: Color.menu.selectedText
  property color border: Color.menu.border
  property var borderSpec: Border.surfaceSpec("menu", "border", border, Math.max(1, Style.space(2)))
  property color scrim: Color.menu.scrim
  readonly property int cornerRadius: Style.cornerRadius
  property string fontFamily: Style.font.menuFamily
  property int contentMargin: Style.spacing.panelPadding
  property int contentSpacing: Style.spacing.md
  property int cardWidth: Math.min(Style.space(520), panel.width - Style.gapsOut * 2)

  readonly property var parsed: Convert.parseQuery(filterText, defaultTo, defaultFrom)
  readonly property double converted: Convert.convert(parsed.amount, parsed.from, parsed.to, rates)
  readonly property bool hasResult: !isNaN(converted)
  readonly property string resultText: hasResult
    ? Convert.formatNumber(converted, true) + " " + parsed.to
    : ""
  readonly property string copyText: hasResult ? Convert.formatNumber(converted, false) : ""

  readonly property bool ratesLoaded: Object.keys(rates).length > 0

  function open(payloadJson) {
    root.opened = true
    root.filterText = ""
    root.refreshIfStale()
    Qt.callLater(function() { keyCatcher.forceActiveFocus() })
  }

  function close() {
    root.opened = false
  }

  function dismiss() {
    root.opened = false
    if (root.shell && typeof root.shell.hide === "function")
      root.shell.hide((root.manifest && root.manifest.id) || "hector.currency")
  }

  function toggle() {
    if (root.opened) root.dismiss()
    else root.open("{}")
  }

  function setFilter(nextFilter) {
    root.filterText = nextFilter
  }

  function loadRates(raw) {
    try {
      var data = JSON.parse(raw)
      if (!data || !data.rates) return
      var next = {}
      for (var code in data.rates) next[code] = data.rates[code]
      next[data.base || "EUR"] = 1          // the base is implicit in the payload
      root.rates = next
    } catch (e) {
      // A truncated cache just means we keep whatever is already in memory.
    }
  }

  function refreshIfStale() {
    if (fetchProc.running) return
    if (root.ratesLoaded && Date.now() - root.lastFetchMs < root.refreshIntervalMs) return
    root.lastFetchMs = Date.now()
    fetchProc.running = true
  }

  function copyResult() {
    if (!root.copyText) return
    root.dismiss()
    Quickshell.execDetached(["wl-copy", root.copyText])
  }

  Component.onCompleted: root.refreshIfStale()

  // Live rates, cached on disk so the bar still answers while offline.
  FileView {
    id: cacheFile
    path: root.cachePath
    printErrors: false
    watchChanges: true
    onLoaded: root.loadRates(text())
    onFileChanged: reload()
  }

  // curl writes to a temp file and renames, so a killed fetch can never leave
  // a half-written cache behind for FileView to choke on.
  Process {
    id: fetchProc
    command: ["sh", "-c",
      "mkdir -p \"$(dirname \"$1\")\" && curl -fsS --max-time 8 \"$2\" -o \"$1.tmp\" && mv \"$1.tmp\" \"$1\"",
      "sh", root.cachePath, root.ratesUrl]
    onExited: cacheFile.reload()
  }

  PanelWindow {
    id: panel
    visible: root.opened
    anchors { top: true; bottom: true; left: true; right: true }
    color: "transparent"
    WlrLayershell.namespace: "omarchy-currency"
    WlrLayershell.layer: WlrLayer.Overlay
    WlrLayershell.keyboardFocus: WlrKeyboardFocus.Exclusive
    exclusionMode: ExclusionMode.Ignore

    Rectangle {
      anchors.fill: parent
      color: root.scrim
    }

    MouseArea {
      anchors.fill: parent
      onClicked: root.dismiss()
    }

    BorderSurface {
      id: card
      width: root.cardWidth
      height: card.contentTopInset + card.contentBottomInset + content.height
      radius: root.cornerRadius
      anchors.centerIn: parent
      color: root.background
      borderSpec: root.borderSpec
      padding: root.contentMargin

      MouseArea { anchors.fill: parent; onClicked: {} }

      Item {
        id: keyCatcher
        anchors.fill: parent
        focus: true

        Keys.priority: Keys.BeforeItem
        Keys.onPressed: function(event) {
          if (event.key === Qt.Key_Escape) {
            if (root.filterText) root.setFilter("")
            else root.dismiss()
            event.accepted = true
          } else if (Util.editsFilter(event, root.filterText)) {
            root.setFilter(Util.editedFilter(event, root.filterText))
            event.accepted = true
          } else if (event.key === Qt.Key_Return || event.key === Qt.Key_Enter) {
            root.copyResult()
            event.accepted = true
          } else if (event.text && event.text.length === 1 && event.text.charCodeAt(0) >= 32 && event.text.charCodeAt(0) !== 127) {
            root.setFilter(root.filterText + event.text)
            event.accepted = true
          }
        }
      }

      // One line: what you typed on the left, the answer on the right.
      Item {
        id: content
        width: card.width - card.contentLeftInset - card.contentRightInset
        x: card.contentLeftInset
        y: card.contentTopInset
        height: Math.max(queryRow.height, answer.implicitHeight)

        Text {
          id: answer
          anchors.right: parent.right
          anchors.verticalCenter: parent.verticalCenter
          visible: root.hasResult
          text: root.resultText
          color: root.accent
          font.family: root.fontFamily
          font.pixelSize: Style.font.heading
          font.bold: true
          elide: Text.ElideRight
          // Never crowd the query out of its own bar.
          width: Math.min(implicitWidth, parent.width * 0.6)
        }

        Row {
          id: queryRow
          anchors.left: parent.left
          anchors.verticalCenter: parent.verticalCenter
          spacing: Style.space(2)
          width: parent.width - (answer.visible ? answer.width + root.contentSpacing : 0)

          Text {
            id: query
            text: root.filterText
            color: root.foreground
            font.family: root.fontFamily
            font.pixelSize: Style.font.heading
            elide: Text.ElideLeft
            width: Math.min(implicitWidth, queryRow.width - caret.width - queryRow.spacing)
          }

          Rectangle {
            id: caret
            width: Math.max(1, Style.space(2))
            height: query.font.pixelSize
            anchors.verticalCenter: query.verticalCenter
            color: root.foreground
            opacity: 0.8

            SequentialAnimation on opacity {
              running: root.opened
              loops: Animation.Infinite
              NumberAnimation { to: 0; duration: 500; easing.type: Easing.InOutQuad }
              NumberAnimation { to: 0.8; duration: 500; easing.type: Easing.InOutQuad }
            }
          }
        }
      }
    }
  }
}
