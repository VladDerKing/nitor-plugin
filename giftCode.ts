/*
Nitor Plugin — Equicord / Vencord userplugin
I am not responsible for any damage caused by this plugin; use at your own risk
Vencord does not endorse/support this plugin (Works with Equicord as well)
See README for configuration and support
https://github.com/nitor-project/nitor-plugin
*/

import { Constants, RestAPI } from "@webpack/common";

import type { GiftCodeResolution, GiftResolution } from "./types";

/** HTTP statuses that really mean "this code does not exist". */
const INVALID_STATUSES = [400, 404];

function isExhausted(body: GiftCodeResolution) {
    if (body.redeemed === true) return true;

    return typeof body.uses === "number"
        && typeof body.max_uses === "number"
        && body.max_uses > 0
        && body.uses >= body.max_uses;
}

function readName(body: GiftCodeResolution) {
    return body.subscription_plan?.name ?? body.store_listing?.sku?.name ?? null;
}

function readStatus(error: unknown) {
    if (typeof error === "object" && error !== null) {
        const { status } = error as { status?: unknown; };
        if (typeof status === "number") return status;
    }

    return 0;
}

/**
 * Asks Discord what a gift code is without redeeming it.
 *
 * A rate limit or a network failure returns `error`, never `invalid`, so a
 * real gift is never thrown away because of a transient problem.
 */
export async function resolveGift(code: string): Promise<GiftResolution> {
    try {
        const response: { body: GiftCodeResolution; } = await RestAPI.get({
            url: Constants.Endpoints.GIFT_CODE_RESOLVE(code),
            query: {
                with_application: false,
                with_subscription_plan: true
            },
            oldFormErrors: true
        });

        const body = response.body ?? {};

        return {
            status: "ok",
            exhausted: isExhausted(body),
            name: readName(body)
        };
    } catch (error) {
        return {
            status: INVALID_STATUSES.includes(readStatus(error)) ? "invalid" : "error",
            exhausted: false,
            name: null
        };
    }
}
