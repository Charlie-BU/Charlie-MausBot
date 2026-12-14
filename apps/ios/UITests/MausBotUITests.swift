import XCTest

@MainActor
final class MausBotUITests: XCTestCase {
    private let app = XCUIApplication()

    private func launch(_ mode: String = "--ui-fixture", extra: [String] = []) {
        continueAfterFailure = false
        app.launchArguments = [mode, "-AppleLanguages", "(zh-Hans)", "-AppleLocale", "zh_CN"] + extra
        app.launch()
    }

    private func element(_ id: String) -> XCUIElement {
        switch id {
        case "composer", "pair-address", "filter": app.textFields[id]
        case "pair-code": app.secureTextFields[id]
        case "draft-editor": app.textViews[id]
        default: app.descendants(matching: .any).matching(identifier: id).firstMatch
        }
    }

    @discardableResult
    private func visible(_ id: String, file: StaticString = #filePath, line: UInt = #line) -> XCUIElement {
        let target = element(id)
        XCTAssertTrue(target.waitForExistence(timeout: 6), "Missing \(id)", file: file, line: line)
        return target
    }

    private func capture(_ name: String) {
        let shot = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        shot.name = name
        shot.lifetime = .keepAlways
        add(shot)
    }

    private func auditControls() throws {
        try app.performAccessibilityAudit(for: [.hitRegion, .textClipped, .sufficientElementDescription, .trait])
    }

    private func checkKeyboardEdge(_ input: XCUIElement, file: StaticString = #filePath, line: UInt = #line) {
        let keyboard = app.keyboards.firstMatch
        // The Pinyin keyboard exposes its left padding as a key. Test a real letter.
        let letter = keyboard.keys.matching(NSPredicate(format: "label MATCHES[c] %@", "[a-z]")).firstMatch
        guard keyboard.waitForExistence(timeout: 4),
              letter.wait(for: \.isHittable, toEqual: true, timeout: 4),
              app.frame.intersection(keyboard.frame).height >= 44 else {
            XCTFail("Software keyboard is offscreen or covered", file: file, line: line)
            return
        }
        // The iOS 27 keyboard element excludes the candidate row of the Pinyin keyboard.
        let panel = app.otherElements["inputView"].firstMatch
        let edge = panel.exists ? panel.frame.minY : keyboard.frame.minY
        let gap = edge - input.frame.maxY
        print("Keyboard top \(edge), composer text gap \(gap)")
        XCTAssertTrue((-2...42).contains(gap), "Input to keyboard distance \(gap)", file: file, line: line)
        XCTAssertTrue(input.isHittable, file: file, line: line)
    }

    @discardableResult
    private func enterDraft(_ text: String, in input: XCUIElement,
                            file: StaticString = #filePath, line: UInt = #line) -> XCUIElement {
        input.tap()
        input.typeText(text)
        // typeText temporarily connects a hardware keyboard and moves the composer.
        checkKeyboardEdge(input, file: file, line: line)
        XCTAssertEqual(input.value as? String, text, file: file, line: line)
        let send = visible("send", file: file, line: line)
        XCTAssertTrue(send.wait(for: \.isHittable, toEqual: true, timeout: 3), file: file, line: line)
        return send
    }

    private func openPeer(_ id: String, file: StaticString = #filePath, line: UInt = #line) {
        let search = visible("search", file: file, line: line)
        let row = element("peer-" + id)
        // A row behind the floating footer can report a hit point that opens Search.
        if !row.exists || !row.isHittable || row.frame.maxY > search.frame.minY { app.swipeUp() }
        XCTAssertTrue(row.isHittable, file: file, line: line)
        XCTAssertLessThan(row.frame.midY, search.frame.minY, file: file, line: line)
        row.tap()
    }

    func testPairOnlyAfterBothFields() {
        launch("--ui-pair")
        visible("pair-scan")
        capture("首次配对")
        visible("pair-manual").tap()
        let connect = visible("pair-connect")
        XCTAssertFalse(connect.isEnabled)
        capture("输入配对信息")
        let address = visible("pair-address")
        address.tap()
        address.typeText("127.0.0.1:8080")
        XCTAssertFalse(connect.isEnabled)
        let credential = visible("pair-code")
        credential.tap()
        credential.typeText("123456")
        XCTAssertTrue(connect.isEnabled)
        capture("手动配对")
        address.tap()
        address.typeText("1")
        XCTAssertFalse(connect.isEnabled)
    }

    func testDraftBelongsToItsConversation() {
        launch()
        let chief = visible("chief")
        capture("工作区")
        chief.tap()
        let composer = visible("composer")
        capture("聊天")
        XCTAssertTrue(visible("dictate").isEnabled)
        let send = enterDraft("Keep this draft", in: composer)
        XCTAssertTrue(send.isEnabled)
        capture("草稿和键盘")
        visible("open-list").tap()
        visible("search").tap()
        visible("draft-plan/draft")
        capture("从搜索找回草稿")
        visible("close-panel").tap()
        visible("peer-read").tap()
        visible("dictate")
        XCTAssertFalse(element("send").exists)
        visible("open-list").tap()
        visible("chief").tap()
        XCTAssertEqual(visible("composer").value as? String, "Keep this draft")
        XCTAssertTrue(visible("send").isEnabled)
    }

    func testLongDraftRoundTrip() {
        launch()
        visible("chief").tap()
        let input = visible("composer")
        let lines = "Review\nFirst item\nSecond item\nLast item\nFinish"
        enterDraft(lines, in: input)
        let expand = visible("expand-editor")
        XCTAssertTrue(expand.wait(for: \.isHittable, toEqual: true, timeout: 3))
        expand.tap()
        let editor = visible("draft-editor")
        XCTAssertEqual(editor.value as? String, lines)
        visible("format-bullets").tap()
        let result = editor.value as? String
        XCTAssertTrue(result?.contains("- ") == true)
        capture("编辑长消息")
        visible("toggle-preview").tap()
        visible("draft-preview")
        capture("Markdown 预览")
        visible("toggle-preview").tap()
        XCTAssertEqual(visible("draft-editor").value as? String, result)
        visible("collapse-editor").tap()
        XCTAssertEqual(visible("composer").value as? String, result)
        XCTAssertTrue(visible("send").isEnabled)
    }

    private func swatch(_ ink: String, file: StaticString = #filePath, line: UInt = #line) -> XCUIElement {
        let color = element("ink-" + ink)
        if !color.exists || !color.isHittable { app.swipeUp() }
        XCTAssertTrue(color.isHittable, "Cannot reach " + ink, file: file, line: line)
        return color
    }

    func testIdentityPreviewAndDiscard() {
        launch()
        visible("chief").tap()
        visible("identity").tap()
        XCTAssertFalse(visible("save-bot").isEnabled)
        visible("shape-clover").tap()
        let green = swatch("green")
        green.tap()
        XCTAssertTrue(green.isSelected)
        XCTAssertTrue(visible("save-bot").isEnabled)
        capture("预览形象")
        visible("close-panel").tap()
        visible("identity").tap()
        XCTAssertFalse(visible("save-bot").isEnabled)
        XCTAssertTrue(swatch("orange").isSelected)
        swatch("green").tap()
        visible("save-bot").tap()
        visible("composer")
        capture("换色后的历史消息")
        visible("identity").tap()
        XCTAssertTrue(swatch("green").isSelected)
        XCTAssertFalse(visible("save-bot").isEnabled)
    }

    func testOutgoingGlassFollowsAvatar() {
        launch()
        visible("chief").tap()
        visible("identity").tap()
        let sample = visible("bubble-preview")
        for ink in ["orange", "black", "brown", "red", "amber", "yellow", "green", "teal", "blue", "purple", "pink", "gray"] {
            let color = swatch(ink)
            if !color.isSelected { color.tap() }
            XCTAssertTrue(color.isSelected)
            XCTAssertEqual(sample.value as? String, color.label)
            XCTAssertTrue(sample.isHittable)
            print("Bubble \(ink) \(sample.frame) in \(app.frame)")
            capture("形象色-" + ink)
        }
        visible("close-panel").tap()
        XCTAssertTrue(visible("user-next").isHittable)
        capture("取消换色")
    }

    func testModelSelectionNeedsAChange() throws {
        launch()
        visible("chief").tap()
        visible("model").tap()
        XCTAssertFalse(visible("apply-model").isEnabled)
        let option = visible("model-claude-opus-5")
        option.tap()
        XCTAssertTrue(option.isSelected)
        XCTAssertTrue(visible("apply-model").isEnabled)
        capture("为整个 Bot 选择模型")
        try auditControls()
    }

    func testQuestionRequiresAnAnswer() {
        launch()
        visible("chief")
        openPeer("art")
        visible("pending-action").tap()
        XCTAssertFalse(visible("submit-answer").isEnabled)
        visible("answer-0-0").tap()
        XCTAssertTrue(visible("submit-answer").isEnabled)
        capture("待确认")
        visible("answer-0-0").tap()
        XCTAssertFalse(visible("submit-answer").isEnabled)
    }

    func testConversationAndToolDisclosure() {
        launch()
        let disclosure = visible("conversations-read")
        disclosure.tap()
        XCTAssertTrue(visible("thread-notes").isHittable)
        disclosure.tap()
        XCTAssertTrue(element("thread-notes").waitForNonExistence(timeout: 3))
        visible("chief").tap()
        let steps = visible("work-steps")
        steps.tap()
        XCTAssertTrue(visible("work-step-calendar").isHittable)
        capture("展开工作过程")
        steps.tap()
        XCTAssertTrue(element("work-step-calendar").waitForNonExistence(timeout: 3))
        XCTAssertTrue(visible("reply-agenda").isHittable)
    }

    func testComposerKeepsFocusAcrossActionChanges() {
        launch()
        visible("chief").tap()
        visible("dictate")
        let input = visible("composer")
        input.tap()
        checkKeyboardEdge(input)
        capture("键盘展开")
        input.typeText("A")
        XCTAssertTrue(visible("send").isEnabled)
        input.typeText("BC")
        XCTAssertEqual(input.value as? String, "ABC")
        input.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: 3))
        checkKeyboardEdge(input)
        XCTAssertTrue(visible("dictate").wait(for: \.isHittable, toEqual: true, timeout: 3))
        XCTAssertFalse(element("send").exists)
    }

    func testLocalStreamFinishesAtTheLatestMessage() {
        launch()
        visible("chief").tap()
        let input = visible("composer")
        let send = enterDraft("帮我写一条给小满的提醒。", in: input)
        capture("发送前")
        send.tap()
        checkReplyAboveComposer(input)
        capture("流式样例完成")
    }

    private func checkReplyAboveComposer(_ input: XCUIElement) {
        let ending = app.descendants(matching: .any)
            .matching(NSPredicate(format: "label CONTAINS %@", "负责人记下来")).firstMatch
        XCTAssertTrue(ending.waitForExistence(timeout: 25))
        XCTAssertTrue(element("stop").waitForNonExistence(timeout: 3))
        XCTAssertTrue(visible("dictate").isHittable)
        checkKeyboardEdge(input)
        XCTAssertTrue(ending.isHittable)
        XCTAssertFalse(app.staticTexts["剪贴板图片"].exists)
        XCTAssertLessThan(ending.frame.maxY, input.frame.minY)
    }

    func testReadEarlierMessagesWhileStreaming() {
        launch(extra: ["--ui-history"])
        visible("chief").tap()
        let input = visible("composer")
        enterDraft("请起草一条提醒。", in: input).tap()
        visible("stop")
        let start = app.coordinate(withNormalizedOffset: CGVector(dx: 0.45, dy: 0.24))
        let end = app.coordinate(withNormalizedOffset: CGVector(dx: 0.45, dy: 0.54))
        start.press(forDuration: 0.10, thenDragTo: end, withVelocity: .slow, thenHoldForDuration: 0.12)
        let jump = visible("jump-to-latest")
        XCTAssertTrue(jump.isHittable)
        XCTAssertLessThan(jump.frame.maxY, input.frame.minY)
        let agenda = visible("reply-agenda")
        let readingY = agenda.frame.minY
        capture("上翻阅读")
        XCTAssertTrue(element("stop").waitForNonExistence(timeout: 23))
        XCTAssertTrue(jump.isHittable)
        XCTAssertEqual(agenda.frame.minY, readingY, accuracy: 2)
        print("Agenda before and after streaming \(readingY) -> \(agenda.frame.minY)")
        capture("回复完成后保留阅读位置")
        jump.tap()
        XCTAssertTrue(jump.waitForNonExistence(timeout: 4))
        let ending = app.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", "负责人记下来")).firstMatch
        XCTAssertTrue(ending.waitForExistence(timeout: 4))
        XCTAssertTrue(ending.isHittable)
        XCTAssertLessThan(ending.frame.maxY, input.frame.minY)
        capture("回到最新")
    }

    func testStopPartialReplyAndSendAgain() {
        launch()
        visible("chief").tap()
        let input = visible("composer")
        enterDraft("先写一条短消息。", in: input).tap()
        visible("stop").tap()
        XCTAssertTrue(app.staticTexts["已停止"].waitForExistence(timeout: 4))
        XCTAssertFalse(element("stop").exists)
        capture("中途停止")
        enterDraft("再写一版。", in: input).tap()
        visible("stop")
        XCTAssertTrue(element("stop").waitForNonExistence(timeout: 23))
        XCTAssertTrue(visible("dictate").isHittable)
        let result = app.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", "负责人记下来"))
        XCTAssertEqual(result.count, 1)
        capture("停止再发")
    }

    func testDraftAfterResumeAndRotation() {
        launch()
        visible("chief").tap()
        let input = visible("composer")
        let draft = "周五下午两点见。"
        let send = enterDraft(draft, in: input)
        XCUIDevice.shared.press(.home)
        app.activate()
        XCTAssertEqual(visible("composer").value as? String, draft)
        if !app.keyboards.firstMatch.exists { input.tap() }
        checkKeyboardEdge(input)
        capture("回到前台")
        XCUIDevice.shared.orientation = .landscapeLeft
        defer { XCUIDevice.shared.orientation = .portrait }
        visible("composer")
        XCTAssertTrue(send.isHittable)
        checkKeyboardEdge(input)
        capture("横屏输入")
        XCUIDevice.shared.orientation = .portrait
        XCTAssertEqual(visible("composer").value as? String, draft)
        checkKeyboardEdge(input)
        visible("open-list").tap()
        XCTAssertTrue(app.keyboards.firstMatch.waitForNonExistence(timeout: 4))
        visible("chief").tap()
        XCTAssertEqual(visible("composer").value as? String, draft)
        capture("收键盘后恢复底部")
        XCTAssertFalse(app.keyboards.firstMatch.exists)
        XCTAssertGreaterThan(input.frame.maxY, app.frame.height - 100)
    }

    func testLargeTypeComposerAndSend() {
        launch(extra: ["-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityL"])
        visible("chief").tap()
        let input = visible("composer")
        capture("大字对话")
        let send = enterDraft("走查改到下午两点。", in: input)
        capture("大字输入")
        send.tap()
        checkReplyAboveComposer(input)
        capture("大字收发完成")
    }

    func testMixedLanguageAndCode() {
        launch(extra: ["--ui-type"])
        visible("peer-read").tap()
        let input = visible("composer")
        let code = app.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", "open MausBot.xcodeproj")).firstMatch
        let end = app.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", "一起确认下一步")).firstMatch
        XCTAssertTrue(code.waitForExistence(timeout: 4))
        XCTAssertTrue(end.waitForExistence(timeout: 4))
        XCTAssertTrue(end.isHittable)
        XCTAssertLessThanOrEqual(end.frame.maxY, input.frame.minY)
        XCTAssertTrue(visible("reactions-minutes").isHittable)
        capture("中英混排与代码")
        enterDraft("周五 14:00，Studio A 见。", in: input)
        let badge = visible("reactions-minutes")
        XCTAssertTrue(end.isHittable && badge.isHittable)
        let clearance = input.frame.minY - badge.frame.midY
        print("Last reaction to input \(clearance)")
        XCTAssertGreaterThanOrEqual(clearance, 24)
        capture("中英混排输入")
    }

    func testInteractiveDrawerRoundTrip() {
        launch()
        visible("chief").tap()
        visible("composer")
        let start = app.coordinate(withNormalizedOffset: CGVector(dx: 0.035, dy: 0.41))
        let end = app.coordinate(withNormalizedOffset: CGVector(dx: 0.82, dy: 0.41))
        start.press(forDuration: 0.08, thenDragTo: end, withVelocity: .slow, thenHoldForDuration: 0.1)
        XCTAssertTrue(visible("chief").isHittable)
        capture("左缘拉回列表")
        end.press(forDuration: 0.08, thenDragTo: start, withVelocity: .slow, thenHoldForDuration: 0.1)
        XCTAssertTrue(visible("composer").isHittable)
        XCTAssertFalse(element("cancel-reference").exists)
    }

    func testSwitchBetweenMarkdownAndSource() {
        launch()
        visible("chief").tap()
        visible("reply-agenda").tap()
        let control = visible("toggle-source-agenda")
        XCTAssertEqual(control.label, "查看原文")
        capture("消息操作")
        control.tap()
        XCTAssertTrue(control.waitForNonExistence(timeout: 3))
        let source = app.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", "## 产品走查")).firstMatch
        XCTAssertTrue(source.waitForExistence(timeout: 3))
        capture("消息原文")
        visible("reply-agenda").tap()
        let back = visible("toggle-source-agenda")
        XCTAssertEqual(back.label, "查看排版")
        back.tap()
        XCTAssertTrue(source.waitForNonExistence(timeout: 3))
        visible("reply-agenda")
    }

    func testSlowSwipeOnReplyAndEdgeNavigation() {
        launch()
        visible("chief").tap()
        let title = visible("reply-agenda")
        XCTAssertTrue(title.isHittable)
        let edge = app.coordinate(withNormalizedOffset: .zero)
            .withOffset(CGVector(dx: 18, dy: title.frame.midY))
        edge.press(forDuration: 0.08, thenDragTo: edge.withOffset(CGVector(dx: app.frame.width * 0.72, dy: 0)),
                   withVelocity: .default, thenHoldForDuration: 0.08)
        visible("chief").tap()
        let start = visible("reply-agenda").coordinate(withNormalizedOffset: CGVector(dx: 0.25, dy: 0.5))
        XCTAssertFalse(element("cancel-reference").exists)
        start.press(forDuration: 0.07, thenDragTo: start.withOffset(CGVector(dx: 112, dy: 0)),
                    withVelocity: .slow, thenHoldForDuration: 0.13)
        let cancel = visible("cancel-reference")
        checkKeyboardEdge(visible("composer"))
        capture("右滑引用 Bot 回复")
        cancel.tap()
        XCTAssertTrue(cancel.waitForNonExistence(timeout: 3))
    }

    func testReplyAndCancelPreservesText() {
        launch()
        visible("chief").tap()
        let text = visible("user-next")
        let start = text.coordinate(withNormalizedOffset: CGVector(dx: 0.15, dy: 0.5))
        let end = start.withOffset(CGVector(dx: 95, dy: 0))
        start.press(forDuration: 0.1, thenDragTo: end)
        let cancel = visible("cancel-reference")
        let input = visible("composer")
        enterDraft("Follow up", in: input)
        capture("右滑引用")
        cancel.tap()
        XCTAssertFalse(element("cancel-reference").exists)
        XCTAssertEqual(visible("composer").value as? String, "Follow up")
    }

    func testReactionOnBubbleCorner() {
        launch()
        visible("chief").tap()
        let reaction = visible("reactions-agenda")
        let lastLine = app.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", "放进日历邀请")).firstMatch
        XCTAssertTrue(lastLine.waitForExistence(timeout: 4))
        let corner = reaction.frame
        let text = lastLine.frame
        print("Agenda last line \(text), reaction \(corner)")
        XCTAssertTrue(reaction.isHittable)
        XCTAssertGreaterThanOrEqual(corner.width, 44)
        XCTAssertGreaterThanOrEqual(corner.height, 44)
        XCTAssertGreaterThan(corner.midX, text.maxX)
        XCTAssertEqual(corner.midY, text.maxY + 13, accuracy: 4)
        capture("右下角表情")
        reaction.tap()
        XCTAssertTrue(reaction.waitForNonExistence(timeout: 3))
        XCTAssertFalse(element("react-agenda-👍").exists)
        capture("取消表情")
        visible("reply-agenda").tap()
        visible("react-agenda-❤️").tap()
        XCTAssertTrue(reaction.waitForExistence(timeout: 3))
        XCTAssertTrue(reaction.label.contains("❤️"))
        XCTAssertFalse(element("react-agenda-👍").exists)
        capture("更换表情")
    }

    func testReactionsFollowTheLastAttachment() {
        launch(extra: ["--ui-reactions"])
        visible("chief").tap()
        for (id, name) in [("poster", "花朵.png"), ("document", "走查.pdf"), ("files", "配色.pdf")] {
            let file = app.buttons["打开 " + name].firstMatch
            XCTAssertTrue(file.waitForExistence(timeout: 5))
            let badge = visible("reactions-" + id)
            XCTAssertTrue(badge.isHittable)
            if id == "poster" { XCTAssertLessThan(file.frame.width, file.frame.height) }
            if id == "document" { XCTAssertGreaterThan(badge.frame.width, 44) }
            XCTAssertEqual(badge.frame.maxX, file.frame.maxX + 14, accuracy: 3)
            XCTAssertEqual(badge.frame.midY, file.frame.maxY - 7, accuracy: 3)
        }
        capture("附件的右下角回应")
        let badge = visible("reactions-files")
        badge.tap()
        XCTAssertTrue(badge.waitForNonExistence(timeout: 4))
        XCTAssertTrue(visible("composer").isHittable)
    }

    func testShortMessagesAndMultipleReactions() {
        launch(extra: ["--ui-reactions"])
        visible("peer-read").tap()
        for id in ["short", "many", "long", "link"] {
            let badge = visible("reactions-" + id)
            XCTAssertTrue(badge.isHittable, "Unreachable badge on " + id)
            XCTAssertGreaterThan(badge.frame.minX, 0)
            if id == "short" {
                XCTAssertEqual(badge.frame.midX, app.frame.maxX - 21, accuracy: 3)
            }
            print("\(id) badge \(badge.frame)")
        }
        capture("短消息和多表情")
        visible("reactions-many").tap()
        let choice = app.buttons.matching(NSPredicate(format: "label CONTAINS %@", "🎉")).firstMatch
        XCTAssertTrue(choice.waitForExistence(timeout: 3))
        capture("选择回应")
        choice.tap()
        XCTAssertTrue(choice.waitForNonExistence(timeout: 3))
        XCTAssertTrue(visible("reactions-many").isHittable)
    }

    func testInspectQueuedMessageAndKeepIt() {
        launch(extra: ["--ui-queue"])
        visible("chief").tap()
        let steer = visible("queue-steer")
        XCTAssertEqual(steer.label, "全部插话")
        steer.tap()
        XCTAssertTrue(app.buttons["确认插话"].firstMatch.waitForExistence(timeout: 5))
        capture("整队插话确认")
        visible("继续排队").tap()
        let row = visible("queue-open-phone")
        XCTAssertTrue(row.label.contains("手机上看的短版"))
        row.tap()
        let cancel = visible("queue-remove-phone")
        XCTAssertTrue((cancel.value as? String)?.contains("手机上看的短版") == true)
        capture("排队消息全文")
        cancel.tap()
        let keep = visible("继续排队")
        capture("移出队列前确认")
        keep.tap()
        visible("close-panel").tap()
        XCTAssertTrue(visible("queue-open-agenda").isEnabled)
        XCTAssertTrue(visible("queue-open-phone").isEnabled)
    }

    func testRoomMentionsAndDraftRestore() {
        launch()
        visible("chief")
        openPeer("team")
        let composer = visible("composer")
        enterDraft("@", in: composer)
        capture("群聊成员建议")
        visible("mention-art").tap()
        let draft = visible("composer").value as? String
        XCTAssertTrue(draft?.hasPrefix("@小绘") == true)
        XCTAssertFalse(element("mention-art").exists)
        visible("open-list").tap()
        openPeer("team")
        XCTAssertEqual(visible("composer").value as? String, draft)
    }

    func testGoalRequiresAnInstruction() {
        launch()
        visible("chief").tap()
        let composer = visible("composer")
        enterDraft("/", in: composer)
        visible("command-goal").tap()
        XCTAssertFalse(visible("send").isEnabled)
        composer.typeText("Check Friday")
        checkKeyboardEdge(composer)
        XCTAssertEqual(composer.value as? String, "/goal Check Friday")
        XCTAssertTrue(visible("send").isEnabled)
        capture("目标模式")
    }

    func testAppearanceAndResumeStaySelected() {
        launch()
        visible("account").tap()
        let picker = visible("appearance")
        if !picker.isHittable { app.swipeUp() }
        picker.buttons["深色"].tap()
        let toggle = visible("resume-last")
        if !toggle.isHittable { app.swipeUp() }
        XCTAssertEqual(toggle.value as? String, "0")
        toggle.tap()
        visible("close-panel").tap()
        visible("account").tap()
        XCTAssertTrue(visible("appearance").buttons["深色"].isSelected)
        XCTAssertEqual(visible("resume-last").value as? String, "1")
        capture("深色和启动偏好")
    }

    func testOpenConversationByTitle() {
        launch()
        visible("search").tap()
        let input = visible("filter")
        input.tap()
        input.typeText("42")
        capture("对话标题搜索")
        visible("result-notes").tap()
        XCTAssertTrue(visible("identity").label.contains("小满"))
        visible("composer")
        visible("open-list").tap()
        visible("chief")
    }

    func testSearchAndReturn() throws {
        launch(extra: ["-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXXXL"])
        let inbox = visible("inbox")
        XCTAssertTrue(inbox.isHittable)
        XCTAssertEqual(inbox.value as? String, "未读")
        let search = visible("search")
        XCTAssertEqual(search.frame.height, 44, accuracy: 2)
        capture("最大字号工作区")
        try auditControls()
        search.tap()
        visible("filter")
        capture("大字搜索")
        try auditControls()
        visible("close-panel").tap()
        visible("chief").tap()
        let identity = visible("identity")
        XCTAssertTrue(identity.label.contains("MausBot"))
        XCTAssertEqual(identity.frame.height, 44, accuracy: 2)
        capture("最大字号对话")
        try auditControls()
        identity.tap()
        visible("bot-name")
        try auditControls()
        visible("close-panel").tap()
        visible("model").tap()
        XCTAssertFalse(visible("apply-model").isEnabled)
        capture("最大字号模型")
        try auditControls()
    }
}
