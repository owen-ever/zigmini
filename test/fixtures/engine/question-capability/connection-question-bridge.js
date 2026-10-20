import { settledQuestionStatus, unansweredQuestionIds } from "./extension-ui-response.js";
export const sessionQuestionBridges = new WeakMap();
export class ConnectionQuestionBridge {
    constructor(output) {
        this.pending = new Map();
        this.resolved = new Set();
        this.output = output;
    }
    pendingQuestions() {
        return [...this.pending.values()].map(({ frame }) => ({
            ...frame,
            remainingMs: Math.max(0, frame.deadlineAtMs - Date.now()),
        }));
    }
    ask(request, opts) {
        const id = crypto.randomUUID();
        const askedAtMs = Date.now();
        const timeout = opts?.timeout ?? request.timeoutMs;
        const frame = {
            type: "extension_ui_request",
            method: "question",
            id,
            requestId: request.requestId,
            toolCallId: request.requestId,
            waitForAnswer: request.waitForAnswer,
            questions: request.questions,
            timeout,
            askedAtMs,
            deadlineAtMs: askedAtMs + timeout,
            remainingMs: timeout,
        };
        return new Promise((resolve) => {
            let answers = {};
            let comment;
            let timer;
            let finished = false;
            const unanswered = () => unansweredQuestionIds(request.questions, answers);
            const finish = (status, resolvedBy) => {
                if (finished)
                    return;
                finished = true;
                clearTimeout(timer);
                opts?.signal?.removeEventListener("abort", cancel);
                this.pending.delete(id);
                this.resolved.add(id);
                const result = {
                    status,
                    ...(resolvedBy !== undefined ? { resolvedBy } : {}),
                    answers,
                    comment,
                    unanswered: unanswered(),
                    ...(status === "timed_out" ? { autoResolvedAfterMs: Date.now() - askedAtMs } : {}),
                };
                this.output({
                    type: "question_resolved",
                    id,
                    requestId: frame.requestId,
                    toolCallId: frame.toolCallId,
                    outcome: status,
                    ...(result.resolvedBy !== undefined ? { resolvedBy: result.resolvedBy } : {}),
                    answers,
                    comment,
                    unanswered: result.unanswered,
                    deadlineAtMs: frame.deadlineAtMs,
                });
                resolve(result);
            };
            // An aborted dialog is a cancellation unless the aborting side resolved a
            // terminal status of its own: the ask-user extension's idle timer settles
            // the question `timed_out` and aborts with that status, and connections
            // must see the outcome the extension resolved (docs/rpc.md question).
            const cancel = () => {
                const reason = opts?.signal?.reason;
                finish(reason === "timed_out" ? "timed_out" : "cancelled");
            };
            const arm = () => {
                clearTimeout(timer);
                frame.deadlineAtMs = Date.now() + timeout;
                // zgw: a required question (infinite timeout) has no timer; setTimeout(Infinity) fires at once.
                if (Number.isFinite(timeout))
                    timer = setTimeout(() => finish("timed_out"), timeout);
            };
            this.pending.set(id, {
                frame,
                cancel,
                progress: (draft) => {
                    if (draft.answers !== undefined)
                        answers = draft.answers;
                    if (draft.comment !== undefined)
                        comment = draft.comment;
                    arm();
                    opts?.onProgress?.({ answers, comment });
                    if (!finished)
                        this.output({
                            type: "question_updated",
                            id,
                            deadlineAtMs: frame.deadlineAtMs,
                            remainingMs: Math.max(0, frame.deadlineAtMs - Date.now()),
                        });
                },
                respond: (response) => {
                    if ("cancelled" in response) {
                        cancel();
                        return true;
                    }
                    if (!("answers" in response))
                        return false;
                    answers = response.answers;
                    comment = response.comment;
                    const status = settledQuestionStatus(answers, comment);
                    if (status === undefined)
                        return false;
                    finish(status, "rpc_connection");
                    return true;
                },
            });
            arm();
            this.output(frame);
            opts?.signal?.addEventListener("abort", cancel, { once: true });
            if (opts?.signal?.aborted)
                cancel();
        });
    }
    respond(response) {
        const pending = this.pending.get(response.id);
        if (pending)
            return pending.respond(response) || "question_incomplete";
        return this.resolved.has(response.id) ? "question_already_resolved" : false;
    }
    progress(draft) {
        this.pending.get(draft.id)?.progress(draft);
    }
    cancelAll() {
        for (const pending of this.pending.values())
            pending.cancel();
    }
}
export async function degradeQuestion(ui, request, opts) {
    const answers = {};
    const other = "Other (type an answer)";
    for (const question of request.questions) {
        const selected = await ui.select(question.question, [...question.options.map((option) => option.label), other], opts);
        if (selected === other) {
            const text = await ui.input(question.question, undefined, opts);
            if (text?.trim())
                answers[question.id] = { selected: [], text };
        }
        else if (selected !== undefined)
            answers[question.id] = { selected: [selected] };
    }
    const comment = await ui.input("Anything else? (optional)", undefined, opts);
    const unanswered = request.questions.filter((q) => !answers[q.id]).map((q) => q.id);
    return {
        status: comment?.trim() ? "comment-submitted" : unanswered.length ? "cancelled" : "answered",
        ...(comment?.trim() || unanswered.length === 0 ? { resolvedBy: "rpc_connection" } : {}),
        answers,
        comment,
        unanswered,
    };
}
//# sourceMappingURL=connection-question-bridge.js.map