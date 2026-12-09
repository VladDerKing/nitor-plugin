/*
Nitor Plugin — Equicord / Vencord userplugin
I am not responsible for any damage caused by this plugin; use at your own risk
Vencord does not endorse/support this plugin (Works with Equicord as well)
See README for configuration and support
https://github.com/nitor-project/nitor-plugin
*/

import { IpcMainInvokeEvent } from "electron";

import type { NativeWebhookResponse } from "./types";

const REQUEST_TIMEOUT_MS = 10_000;
const MAX_RESPONSE_CHARS = 4096;

/** Kept in step with WEBHOOK_HOSTS in webhook.ts. */
const ALLOWED_HOSTS = [
    "discord.com",
    "discordapp.com",
    "ptb.discord.com",
    "canary.discord.com"
];
const ALLOWED_PATH_PREFIX = "/api/webhooks/";

function reject(reason: string): NativeWebhookResponse {
    return { status: -1, data: reason };
}

/**
 * Posts a webhook from the main process, because the renderer's CSP blocks
 * requests to Discord's webhook endpoints.
 *
 * The renderer already validates the URL. It is validated again here, because
 * the main process has no CSP of its own: without this check any renderer code
 * that reaches this helper could POST anywhere, LAN and localhost included.
 */
const DISCORD_API = "https://discord.com/api/v9";

export async function redeemGiftOnAccount(
    _: IpcMainInvokeEvent,
    token: string,
    code: string,
    channelId: string | null
): Promise<NativeWebhookResponse> {
    if (!token) return reject("No token provided.");
    if (!code) return reject("No gift code provided.");

    try {
        const response = await fetch(
            `${DISCORD_API}/entitlements/gift-codes/${encodeURIComponent(code)}/redeem`,
            {
                method: "POST",
                headers: {
                    "Authorization": token,
                    "Content-Type": "application/json"
                },
                body: JSON.stringify({
                    channel_id: channelId,
                    payment_source_id: null
                }),
                redirect: "error",
                signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
            }
        );

        return {
            status: response.status,
            data: (await response.text()).slice(0, MAX_RESPONSE_CHARS)
        };
    } catch (error) {
        return reject(error instanceof Error ? error.message : String(error));
    }
}

export async function sendWebhook(_: IpcMainInvokeEvent, webhookUrl: string, payload: string): Promise<NativeWebhookResponse> {
    let url: URL;
    try {
        url = new URL(webhookUrl);
    } catch {
        return reject("Webhook URL is invalid.");
    }

    if (url.protocol !== "https:") {
        return reject("Webhook URL must use https.");
    }

    if (!ALLOWED_HOSTS.includes(url.hostname) || !url.pathname.startsWith(ALLOWED_PATH_PREFIX)) {
        return reject("Webhook URL must be a Discord webhook.");
    }

    try {
        url.searchParams.set("wait", "true");

        const response = await fetch(url, {
            method: "POST",
            headers: {
                "Content-Type": "application/json"
            },
            body: payload,
            redirect: "error",
            signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
        });

        return {
            status: response.status,
            data: (await response.text()).slice(0, MAX_RESPONSE_CHARS)
        };
    } catch (error) {
        return reject(error instanceof Error ? error.message : String(error));
    }
}
