/*
Nitor Plugin — Equicord / Vencord userplugin
I am not responsible for any damage caused by this plugin; use at your own risk
Vencord does not endorse/support this plugin (Works with Equicord as well)
See README for configuration and support
https://github.com/nitor-project/nitor-plugin
*/

import type { PluginNative } from "@utils/types";

import type {
    ClaimRequest,
    WebhookEmbed,
    WebhookField,
    WebhookPayload,
    WebhookResult
} from "./types";

const SUCCESS_COLOR = 0x43b581;
const FAILURE_COLOR = 0xf04747;
const SKIPPED_COLOR = 0x747f8d;
const TEST_COLOR = 0x5865f2;
const WEBHOOK_NAME = "NitorPlugin";

const MAX_FIELD_VALUE = 1024;
const MAX_AUTHOR_NAME = 256;
const MAX_ERROR_BODY = 200;

/** Only Discord's own webhook endpoints, so a typo cannot leak events elsewhere. */
export const WEBHOOK_HOSTS = [
    "discord.com",
    "discordapp.com",
    "ptb.discord.com",
    "canary.discord.com"
];
const WEBHOOK_PATH_PREFIX = "/api/webhooks/";

const RETRY_AFTER_CAP_MS = 10_000;

/** Every character Discord treats as markdown, so a crafted name cannot inject links. */
const MARKDOWN_CHARS = /[\\`*_~|>[\]()#+\-.!{}]/g;

/** Posts run one at a time, so a burst of claims cannot fan out into a rate limit. */
let postChain: Promise<unknown> = Promise.resolve();

export function parseWebhookUrl(webhookUrl: string) {
    const trimmed = webhookUrl.trim();
    if (!trimmed) return null;

    let url: URL;
    try {
        url = new URL(trimmed);
    } catch {
        throw new Error("Webhook URL is invalid.");
    }

    if (url.protocol !== "https:") {
        throw new Error("Webhook URL must use https.");
    }

    if (!WEBHOOK_HOSTS.includes(url.hostname) || !url.pathname.startsWith(WEBHOOK_PATH_PREFIX)) {
        throw new Error("Webhook URL must be a Discord webhook, like https://discord.com/api/webhooks/...");
    }

    return url;
}

function getNative() {
    const native = (globalThis as any).VencordNative?.pluginHelpers?.NitorPlugin as PluginNative<typeof import("./native")> | undefined;
    if (!native) {
        throw new Error("Webhook sending requires desktop native support.");
    }

    return native;
}

function createPayload(embeds: WebhookEmbed[]): WebhookPayload {
    return {
        username: WEBHOOK_NAME,
        embeds,
        allowed_mentions: {
            parse: []
        }
    };
}

function createContentPayload(content: string): WebhookPayload {
    return {
        username: WEBHOOK_NAME,
        content,
        allowed_mentions: {
            parse: []
        }
    };
}

function sleep(ms: number) {
    return new Promise<void>(resolve => setTimeout(resolve, ms));
}

function truncate(value: string, limit: number) {
    return value.length > limit
        ? `${value.slice(0, limit - 1)}…`
        : value;
}

function buildUserProfileUrl(userId?: string) {
    return userId ? `https://discord.com/users/${userId}` : null;
}

function buildMessageUrl(request: ClaimRequest) {
    if (!request.channelId || !request.messageId) return null;

    return `https://discord.com/channels/${request.guildId ?? "@me"}/${request.channelId}/${request.messageId}`;
}

function escapeMarkdown(value: string) {
    return value.replace(MARKDOWN_CHARS, "\\$&");
}

function buildField(name: string, value: string): WebhookField {
    return {
        name,
        value: truncate(value, MAX_FIELD_VALUE),
        inline: false
    };
}

function buildGiftTypeField(giftType: string | null): WebhookField | null {
    if (!giftType) return null;

    return buildField("Gift Type:", escapeMarkdown(giftType));
}

function buildAuthorField(request: ClaimRequest): WebhookField | null {
    const label = request.authorName ?? request.authorUsername ?? request.authorId;
    if (!label) return null;

    const safeLabel = escapeMarkdown(label);
    const profileUrl = buildUserProfileUrl(request.authorId);

    return buildField(
        "Code sent by:",
        profileUrl ? `[${safeLabel}](${profileUrl})` : safeLabel
    );
}

function buildMessageField(request: ClaimRequest): WebhookField | null {
    const messageUrl = buildMessageUrl(request);
    if (!messageUrl) return null;

    return buildField("Message:", `[Posted here!](${messageUrl})`);
}

function buildClaimFields(request: ClaimRequest, giftType: string | null) {
    return [
        buildGiftTypeField(giftType),
        buildAuthorField(request),
        buildMessageField(request)
    ].filter((field): field is WebhookField => field != null);
}

function getResultPresentation(result: WebhookResult) {
    switch (result) {
        case "claimed":
            return {
                title: "Claimed a gift!",
                color: SUCCESS_COLOR
            };
        case "skipped":
            return {
                title: "Skipped a gift",
                color: SKIPPED_COLOR
            };
        case "failed":
        default:
            return {
                title: "Failed to claim gift",
                color: FAILURE_COLOR
            };
    }
}

function buildEmbedAuthor(request: ClaimRequest) {
    const name = request.authorName ?? request.authorUsername;
    if (!name) return undefined;

    return {
        name: truncate(name, MAX_AUTHOR_NAME),
        icon_url: request.authorAvatarUrl
    };
}

function buildClaimEmbed(result: WebhookResult, request: ClaimRequest, giftType: string | null): WebhookEmbed {
    const presentation = getResultPresentation(result);

    return {
        title: presentation.title,
        color: presentation.color,
        fields: buildClaimFields(request, giftType),
        timestamp: new Date().toISOString(),
        author: buildEmbedAuthor(request),
        footer: {
            text: WEBHOOK_NAME
        }
    };
}

function buildTestWebhookPayload(): WebhookPayload {
    return createPayload([
        {
            title: "NitorPlugin Webhook Test",
            color: TEST_COLOR,
            description: "Your NitorPlugin webhook is configured correctly.",
            timestamp: new Date().toISOString(),
            footer: {
                text: WEBHOOK_NAME
            }
        }
    ]);
}

function buildClaimWebhookPayload(result: WebhookResult, request: ClaimRequest, giftType: string | null): WebhookPayload {
    return createPayload([
        buildClaimEmbed(result, request, giftType)
    ]);
}

function parseBody(data: string) {
    try {
        return JSON.parse(data) as { message?: string; errors?: unknown; retry_after?: number; };
    } catch {
        return null;
    }
}

export function parseWebhookError(data: string, status: number) {
    if (!data) {
        return `Webhook request failed with status ${status}.`;
    }

    const body = parseBody(data);
    if (!body) {
        return `Webhook request failed with status ${status}: ${truncate(data, MAX_ERROR_BODY)}`;
    }

    const detail = [
        body.message,
        body.errors ? JSON.stringify(body.errors) : null
    ]
        .filter(Boolean)
        .join(" ");

    return detail
        ? `Webhook request failed with status ${status}: ${detail}`
        : `Webhook request failed with status ${status}.`;
}

/** Discord reports retry_after in seconds. */
function readRetryAfterMs(data: string) {
    const retryAfter = parseBody(data)?.retry_after;
    if (typeof retryAfter !== "number" || !Number.isFinite(retryAfter) || retryAfter <= 0) return null;

    return Math.min(RETRY_AFTER_CAP_MS, Math.ceil(retryAfter * 1000));
}

async function send(url: URL, payload: WebhookPayload) {
    return getNative().sendWebhook(url.toString(), JSON.stringify(payload));
}

async function postWebhook(url: URL, payload: WebhookPayload) {
    let { status, data } = await send(url, payload);

    if (status === 429) {
        const waitMs = readRetryAfterMs(data);
        if (waitMs !== null) {
            await sleep(waitMs);
            ({ status, data } = await send(url, payload));
        }
    }

    if (status < 200 || status >= 300) {
        throw new Error(parseWebhookError(data, status));
    }
}

/** Serialises posts so retries and bursts stay in order. */
function queuePost(task: () => Promise<void>) {
    const run = postChain.then(task, task);
    postChain = run.catch(() => undefined);

    return run;
}

export async function sendClaimWebhook(
    webhookUrl: string,
    result: WebhookResult,
    request: ClaimRequest,
    giftType: string | null
) {
    const url = parseWebhookUrl(webhookUrl);
    if (!url) return;

    await queuePost(() => postWebhook(url, buildClaimWebhookPayload(result, request, giftType)));
}

export async function sendTestWebhook(webhookUrl: string) {
    const url = parseWebhookUrl(webhookUrl);
    if (!url) {
        throw new Error("Webhook URL is empty.");
    }

    await queuePost(() => postWebhook(url, buildTestWebhookPayload()));
}

/**
 * Posts a bare gift link as the webhook's message content, so another client
 * running this plugin can see the link in chat and redeem it. The link format
 * matches GIFT_LINK_REGEX in index.tsx.
 */
export async function sendCodeForwardWebhook(webhookUrl: string, code: string) {
    const url = parseWebhookUrl(webhookUrl);
    if (!url) return;

    const payload = createContentPayload(`https://discord.gift/${code}`);
    await queuePost(() => postWebhook(url, payload));
}
