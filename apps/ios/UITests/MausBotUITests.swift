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
        app.descendants(matching: .any).matching(identifier: id).firstMatch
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

    func testPairOnlyAfterBothFields() {
        launch("--ui-pair")
        visible("pair-scan")
        capture("首次配对")
        visible("pair-manual").tap()
        let connect = visible("pair-connect")
        XCTAssertFalse(connect.isEnabled)
        let address = visible("pair-address")
        address.tap()
        address.typeText("127.0.0.1:8080")
        XCTAssertFalse(connect.isEnabled)
        let credential = visible("pair-code")
        credential.tap()
        credential.typeText("123456")
        XCTAssertTrue(connect.isEnabled)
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
        composer.tap()
        composer.typeText("Keep this draft")
        XCTAssertTrue(visible("send").isEnabled)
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
        input.tap()
        let lines = "Review\nFirst item\nSecond item\nLast item\nFinish"
        input.typeText(lines)
        visible("expand-editor").tap()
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

    func testIdentityPreviewAndDiscard() {
        launch()
        visible("chief").tap()
        visible("identity").tap()
        XCTAssertFalse(visible("save-bot").isEnabled)
        visible("shape-clover").tap()
        let green = visible("ink-green")
        if !green.isHittable { app.swipeUp() }
        green.tap()
        XCTAssertTrue(green.isSelected)
        XCTAssertTrue(visible("save-bot").isEnabled)
        capture("预览形象")
        visible("close-panel").tap()
        visible("identity").tap()
        XCTAssertFalse(visible("save-bot").isEnabled)
    }

    func testModelSelectionNeedsAChange() {
        launch()
        visible("chief").tap()
        visible("model").tap()
        XCTAssertFalse(visible("apply-model").isEnabled)
        visible("model-claude-opus-5").tap()
        XCTAssertTrue(visible("apply-model").isEnabled)
        capture("为整个 Bot 选择模型")
    }

    func testQuestionRequiresAnAnswer() {
        launch()
        visible("chief")
        let artist = element("peer-art")
        if !artist.isHittable { app.swipeUp() }
        visible("peer-art").tap()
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
        input.typeText("A")
        XCTAssertTrue(visible("send").isEnabled)
        input.typeText("BC")
        XCTAssertEqual(input.value as? String, "ABC")
        input.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: 3))
        XCTAssertTrue(visible("dictate").isHittable)
        XCTAssertFalse(element("send").exists)
    }

    func testLocalStreamFinishesAtTheLatestMessage() {
        launch()
        visible("chief").tap()
        let input = visible("composer")
        input.tap()
        input.typeText("Reminder")
        visible("send").tap()
        let ending = app.descendants(matching: .any)
            .matching(NSPredicate(format: "label CONTAINS %@", "负责人记下来")).firstMatch
        XCTAssertTrue(ending.waitForExistence(timeout: 25))
        XCTAssertTrue(element("stop").waitForNonExistence(timeout: 3))
        XCTAssertTrue(visible("dictate").isHittable)
        XCTAssertTrue(ending.isHittable)
        capture("流式样例完成")
    }

    func testSwitchBetweenMarkdownAndSource() {
        launch()
        visible("chief").tap()
        visible("reply-agenda").tap()
        let control = visible("toggle-source-agenda")
        XCTAssertEqual(control.label, "查看原文")
        control.tap()
        capture("消息原文")
        visible("reply-agenda").tap()
        let back = visible("toggle-source-agenda")
        XCTAssertEqual(back.label, "查看排版")
        back.tap()
        visible("reply-agenda")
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
        input.tap()
        input.typeText("Follow up")
        capture("右滑引用")
        cancel.tap()
        XCTAssertFalse(element("cancel-reference").exists)
        XCTAssertEqual(visible("composer").value as? String, "Follow up")
    }

    func testInspectQueuedMessageAndKeepIt() {
        launch(extra: ["--ui-queue"])
        visible("chief").tap()
        let steer = visible("queue-steer")
        XCTAssertEqual(steer.label, "全部插话")
        steer.tap()
        XCTAssertTrue(app.buttons["确认插话"].firstMatch.waitForExistence(timeout: 5))
        capture("整队插话确认")
        app.buttons["返回"].firstMatch.tap()
        let row = visible("queue-open-phone")
        XCTAssertTrue(row.label.contains("手机上看的短版"))
        row.tap()
        let cancel = visible("queue-remove-phone")
        XCTAssertTrue((cancel.value as? String)?.contains("手机上看的短版") == true)
        capture("排队消息全文")
        cancel.tap()
        let keep = app.buttons["返回"].firstMatch
        XCTAssertTrue(keep.waitForExistence(timeout: 5))
        keep.tap()
        visible("close-panel").tap()
        XCTAssertTrue(visible("queue-open-agenda").isEnabled)
        XCTAssertTrue(visible("queue-open-phone").isEnabled)
    }

    func testRoomMentionsAndDraftRestore() {
        launch()
        visible("chief")
        if !element("peer-team").isHittable { app.swipeUp() }
        visible("peer-team").tap()
        let composer = visible("composer")
        composer.tap()
        composer.typeText("@")
        capture("群聊成员建议")
        visible("mention-art").tap()
        let draft = visible("composer").value as? String
        XCTAssertTrue(draft?.hasPrefix("@小绘") == true)
        XCTAssertFalse(element("mention-art").exists)
        visible("open-list").tap()
        if !element("peer-team").isHittable { app.swipeUp() }
        visible("peer-team").tap()
        XCTAssertEqual(visible("composer").value as? String, draft)
    }

    func testGoalRequiresAnInstruction() {
        launch()
        visible("chief").tap()
        let composer = visible("composer")
        composer.tap()
        composer.typeText("/")
        visible("command-goal").tap()
        XCTAssertFalse(visible("send").isEnabled)
        composer.typeText("Check Friday")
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

    func testSearchAndReturn() {
        launch(extra: ["-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityL"])
        visible("search").tap()
        visible("filter")
        capture("大字搜索")
        visible("close-panel").tap()
        XCTAssertTrue(visible("chief").exists)
    }
}
