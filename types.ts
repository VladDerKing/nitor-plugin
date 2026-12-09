/*
Nitor Plugin — Equicord / Vencord userplugin
I am not responsible for any damage caused by this plugin; use at your own risk
Vencord does not endorse/support this plugin (Works with Equicord as well)
See README for configuration and support
https://github.com/nitor-project/nitor-plugin
*/

export interface ClaimRequest {
    code: string;
    authorId?: string;
    authorName?: string;
    authorUsername?: string;
    authorAvatarUrl?: string;
    channelId?: string;
    guildId?: string;
    messageId?: string;
}

export type WebhookResult = "claimed" | "failed" | "skipped";

export interface WebhookField {
    name: string;
    value: string;
    inline?: boolean;
}

export interface WebhookEmbed {
    title: string;
    color: number;
    description?: string;
    fields?: WebhookField[];
    timestamp: string;
    author?: {
        name: string;
        icon_url?: string;
    };
    footer?: {
        text: string;
    };
}

export interface WebhookPayload {
    username: string;
    content?: string;
    embeds?: WebhookEmbed[];
    allowed_mentions: {
        parse: string[];
    };
}

export interface NativeWebhookResponse {
    status: number;
    data: string;
}

export interface GiftCodeResolution {
    uses?: number;
    max_uses?: number;
    redeemed?: boolean;
    store_listing?: {
        sku?: {
            name?: string;
        };
    };
    subscription_plan?: {
        name?: string;
    };
}

/**
 * - `ok`: Discord returned the gift.
 * - `invalid`: Discord says the code does not exist.
 * - `error`: rate limited, offline, or server side failure. Says nothing about
 *   the code, so the caller must not treat it as invalid.
 */
export type GiftStatus = "ok" | "invalid" | "error";

export interface GiftResolution {
    status: GiftStatus;
    /** Every use of the gift is taken, or we already redeemed it. */
    exhausted: boolean;
    /** Human readable gift name, when the API exposes one. */
    name: string | null;
}
