/*
Nitor Plugin — Equicord / Vencord userplugin
I am not responsible for any damage caused by this plugin; use at your own risk
Vencord does not endorse/support this plugin (Works with Equicord as well)
See README for configuration and support
https://github.com/nitor-project/nitor-plugin
*/

import { Logger } from "@utils/Logger";
import type { PluginNative } from "@utils/types";
import definePlugin from "@utils/types";
import { MessageJSON } from "@vencord/discord-types";
import { ChannelStore, UserStore } from "@webpack/common";

import { getRedeemGiftCode } from "./giftActions";
import { resolveGift } from "./giftCode";
import { DEFAULT_MAX_QUEUE_SIZE, DEFAULT_REDEEM_DELAY_MS, settings } from "./settings";
import type { ClaimRequest, GiftResolution, WebhookResult } from "./types";
import { sendClaimWebhook, sendCodeForwardWebhook } from "./webhook";

const GIFT_LINK_REGEX = /(?:discord\.gift\/|discord(?:app)?\.com\/gifts?\/)([a-zA-Z0-9]{16,24})/g;

/** How long to wait for redeemGiftCode to call back before freeing the queue. */
const CLAIM_TIMEOUT_MS = 15_000;
/** How many codes to remember so the same code is never redeemed twice. */
const SEEN_CODE_LIMIT = 500;
const MAX_REDEEM_DELAY_MS = 60_000;
const MAX_QUEUE_LIMIT = 200;

const logger = new Logger("NitorPlugin");

const NO_RESOLUTION: GiftResolution = { status: "error", exhausted: false, name: null };

let startTime = 0;
let claiming = false;
let lastRedeemAt = 0;
let queueTimer: ReturnType<typeof setTimeout> | null = null;
/** Bumped by resetState, so work started before a stop can never touch the new state. */
let session = 0;
const claimQueue: ClaimRequest[] = [];
const seenCodes = new Set<string>();

function clearQueueTimer() {
    if (queueTimer !== null) {
        clearTimeout(queueTimer);
        queueTimer = null;
    }
}

function resetState() {
    session++;
    clearQueueTimer();
    startTime = Date.now();
    lastRedeemAt = 0;
    claimQueue.length = 0;
    seenCodes.clear();
    claiming = false;
}

function toError(error: unknown): Error {
    if (error instanceof Error) return error;

    if (typeof error === "object" && error !== null) {
        const payload = error as {
            status?: unknown;
            message?: unknown;
            body?: { message?: unknown; code?: unknown; } | null;
        };

        const parts: string[] = [];
        if (payload.status !== undefined) parts.push(`status ${String(payload.status)}`);

        const message = payload.body?.message ?? payload.message;
        if (message !== undefined) parts.push(String(message));

        const code = payload.body?.code;
        if (code !== undefined) parts.push(`code ${String(code)}`);

        if (parts.length > 0) return new Error(parts.join(", "));

        try {
            return new Error(JSON.stringify(error));
        } catch {
            // Circular payload, fall through to String().
        }
    }

    return new Error(String(error));
}

function clampNumber(value: unknown, fallback: number, min: number, max: number) {
    // An emptied settings field arrives as "", and Number("") is 0.
    if (typeof value === "string" && value.trim() === "") return fallback;

    const parsed = typeof value === "number" ? value : Number(value);
    if (!Number.isFinite(parsed)) return fallback;

    return Math.min(max, Math.max(min, Math.floor(parsed)));
}

function getRedeemDelayMs() {
    return clampNumber(settings.store.redeemDelayMs, DEFAULT_REDEEM_DELAY_MS, 0, MAX_REDEEM_DELAY_MS);
}

function getMaxQueueSize() {
    return clampNumber(settings.store.maxQueueSize, DEFAULT_MAX_QUEUE_SIZE, 1, MAX_QUEUE_LIMIT);
}

function hasWebhook() {
    return settings.store.webhookUrl.trim().length > 0;
}

function hasForwardWebhook() {
    return settings.store.forwardWebhookUrl.trim().length > 0;
}

function forwardCode(code: string, retryOnFailure: boolean) {
    const url = settings.store.forwardWebhookUrl.trim();
    if (!url) return;

    void sendCodeForwardWebhook(url, code).catch(forwardError => {
        logger.error(`Failed to forward code ${code} to webhook`, forwardError);

        // Nothing else claims the code in forward-only mode, so a failed post
        // must not leave it remembered: a later message can then try again.
        if (retryOnFailure) seenCodes.delete(code);
    });
}

/** Messages posted by a webhook carry webhook_id. Used to break forward loops. */
function isWebhookMessage(message: MessageJSON) {
    return typeof (message as unknown as { webhook_id?: unknown; }).webhook_id === "string";
}

function getNativeHelper() {
    return (globalThis as any).VencordNative?.pluginHelpers?.NitorPlugin as PluginNative<typeof import("./native")> | undefined ?? null;
}

function parseIdList(value: string) {
    return value
        .split(/[^0-9]+/)
        .filter(Boolean);
}

/**
 * A blocklist hit always wins. An empty allowlist allows everything, so an
 * existing install keeps its old behaviour until the user fills one in.
 */
function passesIdFilter(id: string | undefined, allowRaw: string, blockRaw: string) {
    const blocked = parseIdList(blockRaw);
    if (id !== undefined && blocked.includes(id)) return false;

    const allowed = parseIdList(allowRaw);
    if (allowed.length === 0) return true;

    return id !== undefined && allowed.includes(id);
}

/** The flux payload carries guild_id, but the channel is the reliable source. */
function readGuildId(message: MessageJSON) {
    return message.guild_id
        ?? ChannelStore.getChannel(message.channel_id)?.guild_id
        ?? undefined;
}

/** Discord has shipped this field under both spellings, so read both. */
function readGlobalName(message: MessageJSON) {
    const author = message.author as unknown as {
        globalName?: string | null;
        global_name?: string | null;
    } | undefined;

    return author?.globalName ?? author?.global_name ?? undefined;
}

function isOwnMessage(message: MessageJSON) {
    return message.author?.id === UserStore.getCurrentUser()?.id;
}

function isMessageOlderThanStart(message: MessageJSON) {
    return new Date(message.timestamp).getTime() < startTime;
}

function shouldSkipMessage(message: MessageJSON) {
    const { store } = settings;

    if (store.ignoreOwnGiftLinks && isOwnMessage(message)) return true;
    if (!passesIdFilter(readGuildId(message), store.allowedGuildIds, store.blockedGuildIds)) return true;
    if (!passesIdFilter(message.channel_id, store.allowedChannelIds, store.blockedChannelIds)) return true;
    if (!passesIdFilter(message.author?.id, store.allowedUserIds, store.blockedUserIds)) return true;

    return false;
}

function extractGiftCodes(content: string) {
    const codes: string[] = [];

    for (const match of content.matchAll(GIFT_LINK_REGEX)) {
        const code = match[1];
        if (code && !codes.includes(code)) codes.push(code);
    }

    return codes;
}

function markCodeSeen(code: string) {
    seenCodes.add(code);

    // The Set keeps insertion order, so this drops the oldest codes first.
    while (seenCodes.size > SEEN_CODE_LIMIT) {
        const oldest = seenCodes.values().next();
        if (oldest.done) break;
        seenCodes.delete(oldest.value);
    }
}

function createClaimRequest(message: MessageJSON, code: string): ClaimRequest {
    const authorId = message.author?.id;
    const authorAvatar = message.author?.avatar;

    return {
        code,
        authorId,
        authorName: readGlobalName(message) ?? message.author?.username,
        authorUsername: message.author?.username,
        authorAvatarUrl: authorId && authorAvatar
            ? `https://cdn.discordapp.com/avatars/${authorId}/${authorAvatar}.png?size=128`
            : undefined,
        channelId: message.channel_id,
        guildId: readGuildId(message),
        messageId: message.id
    };
}

function notifyClaim(result: WebhookResult, request: ClaimRequest, giftType: string | null) {
    if (!hasWebhook()) return;

    void sendClaimWebhook(
        settings.store.webhookUrl,
        result,
        request,
        giftType
    ).catch(webhookError => {
        logger.error("Failed to send NitorPlugin webhook notification", webhookError);
    });
}

function continueQueue(mySession: number) {
    if (mySession !== session) return;

    claiming = false;
    processQueue();
}

function redeem(request: ClaimRequest, resolution: Promise<GiftResolution>, mySession: number) {
    let settled = false;
    let timedOut = false;
    let watchdog: ReturnType<typeof setTimeout> | null = null;

    const notify = (result: WebhookResult) => {
        void resolution.then(({ name }) => notifyClaim(result, request, name));
    };

    const finish = (result: WebhookResult, error?: Error) => {
        // A claim that was already reported, or that belongs to a previous
        // session, must not report again or free the current queue.
        if (settled) {
            if (timedOut && result === "claimed") {
                logger.log(`Late success for code ${request.code}, it was claimed after all`);
                notify("claimed");
            }
            return;
        }

        settled = true;

        if (watchdog !== null) {
            clearTimeout(watchdog);
            watchdog = null;
        }

        if (result === "claimed") {
            logger.log(`Successfully redeemed code: ${request.code}`);
        } else {
            logger.error(`Failed to redeem code: ${request.code}`, error);
        }

        if (mySession !== session) return;

        notify(result);
        continueQueue(mySession);
    };

    const redeemGiftCode = getRedeemGiftCode();
    if (!redeemGiftCode) {
        finish("failed", new Error("Discord's redeemGiftCode action was not found. Use 'Check wiring' in the plugin settings."));
        return;
    }

    watchdog = setTimeout(() => {
        timedOut = true;
        finish("failed", new Error(`No response after ${CLAIM_TIMEOUT_MS}ms`));
    }, CLAIM_TIMEOUT_MS);

    lastRedeemAt = Date.now();

    try {
        const result = redeemGiftCode({
            code: request.code,
            // Discord's own client passes the channel the gift was seen in.
            options: { channelId: request.channelId ?? null },
            onRedeemed: () => finish("claimed"),
            onError: (error: unknown) => finish("failed", toError(error))
        });

        // Covers an action that rejects instead of calling onError.
        void Promise.resolve(result).catch((error: unknown) => finish("failed", toError(error)));
    } catch (error) {
        finish("failed", toError(error));
    }
}

async function redeemOnMain(request: ClaimRequest, resolution: Promise<GiftResolution>, mySession: number) {
    const token = settings.store.mainAccountToken?.trim();
    if (!token) {
        logger.error("Main account token is not set");
        continueQueue(mySession);
        return;
    }

    const native = getNativeHelper();
    if (!native) {
        logger.error("Native helper not available, main account redeem requires the desktop app");
        continueQueue(mySession);
        return;
    }

    lastRedeemAt = Date.now();

    try {
        const response = await native.redeemGiftOnAccount(token, request.code, request.channelId ?? null);
        if (mySession !== session) return;

        if (response.status >= 200 && response.status < 300) {
            logger.log(`Redeemed code on main account: ${request.code}`);
            void resolution.then(({ name }) => notifyClaim("claimed", request, name));
        } else {
            logger.error(`Failed to redeem on main account: ${request.code} (status ${response.status}): ${response.data}`);
            void resolution.then(({ name }) => notifyClaim("failed", request, name));
        }
    } catch (error) {
        if (mySession !== session) return;
        logger.error(`Error redeeming on main account: ${request.code}`, toError(error));
        void resolution.then(({ name }) => notifyClaim("failed", request, name));
    }

    continueQueue(mySession);
}

async function runClaim(request: ClaimRequest, mySession: number) {
    let resolution: Promise<GiftResolution> = Promise.resolve(NO_RESOLUTION);

    if (settings.store.verifyBeforeRedeem) {
        // Awaited so a code Discord rejects never reaches redeemGiftCode.
        const resolved = await resolveGift(request.code);
        if (mySession !== session) return;

        resolution = Promise.resolve(resolved);

        const unusable = resolved.status === "invalid" || (resolved.status === "ok" && resolved.exhausted);
        if (unusable) {
            const reason = resolved.status === "invalid" ? "invalid code" : "already used up";
            logger.log(`Skipped code ${request.code}: ${reason}`);
            notifyClaim("skipped", request, resolved.name);
            continueQueue(mySession);
            return;
        }

        if (resolved.status === "error") {
            // Rate limited or offline. That says nothing about the code, so try it.
            logger.warn(`Could not verify code ${request.code}, redeeming anyway`);
            // A failed lookup must not keep the code out of a later retry.
            seenCodes.delete(request.code);
        }
    } else if (hasWebhook()) {
        // Not awaited, so the redeem keeps its original speed.
        resolution = resolveGift(request.code);
    }

    if (settings.store.redeemOnMainAccount) {
        await redeemOnMain(request, resolution, mySession);
        return;
    }

    redeem(request, resolution, mySession);
}

function processQueue() {
    if (claiming || queueTimer !== null) return;
    if (claimQueue.length === 0) return;

    const wait = lastRedeemAt === 0
        ? 0
        : Math.max(0, lastRedeemAt + getRedeemDelayMs() - Date.now());

    if (wait > 0) {
        queueTimer = setTimeout(() => {
            queueTimer = null;
            processQueue();
        }, wait);
        return;
    }

    const request = claimQueue.shift();
    if (!request) return;

    const mySession = session;
    claiming = true;

    void runClaim(request, mySession).catch(error => {
        logger.error(`Unexpected error while claiming ${request.code}`, toError(error));
        continueQueue(mySession);
    });
}

/** A dropped code is not marked as seen, so a later message can still claim it. */
function enqueue(request: ClaimRequest) {
    if (claimQueue.length >= getMaxQueueSize()) {
        logger.warn(`Queue is full, dropped code: ${request.code}`);
        return;
    }

    markCodeSeen(request.code);
    claimQueue.push(request);
    processQueue();
}

export default definePlugin({
    name: "NitorPlugin",
    description: "Reacts to Discord gift links on the gateway using the client's built-in redeem action",
    authors: [{
        name: "Nitor Contributors",
        id: 0n
    }],
    tags: ["Chat", "Utility"],
    searchTerms: ["gift", "gateway", "redeem"],
    settings,

    start() {
        resetState();
    },

    stop() {
        resetState();
    },

    flux: {
        MESSAGE_CREATE({ message }: { message: MessageJSON; }) {
            if (!message?.content) return;
            if (isMessageOlderThanStart(message)) return;
            if (shouldSkipMessage(message)) return;

            const fromWebhook = isWebhookMessage(message);
            const forwarding = hasForwardWebhook();
            // Gated on a configured URL, so turning this on without one leaves
            // the client redeeming rather than quietly doing nothing at all.
            const forwardOnly = forwarding && settings.store.forwardOnly;

            for (const code of extractGiftCodes(message.content)) {
                if (seenCodes.has(code)) continue;

                // Only forward codes picked up from real users; a webhook
                // message is almost certainly our own relay coming back.
                if (forwarding && !fromWebhook) {
                    // Marked before the post, so a burst of duplicates in the
                    // same tick cannot forward the code twice.
                    if (forwardOnly) markCodeSeen(code);

                    forwardCode(code, forwardOnly);
                }

                if (forwardOnly) continue;

                enqueue(createClaimRequest(message, code));
            }
        }
    }
});
