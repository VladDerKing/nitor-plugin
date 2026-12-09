/*
Nitor Plugin — Equicord / Vencord userplugin
I am not responsible for any damage caused by this plugin; use at your own risk
Vencord does not endorse/support this plugin (Works with Equicord as well)
See README for configuration and support
https://github.com/nitor-project/nitor-plugin
*/

import { findByPropsLazy } from "@webpack";

/**
 * Discord's own gift redeem action, as shipped in its web bundle:
 *
 *   redeemGiftCode({ code, options: { channelId, paymentSource, loadId }, onRedeemed, onError })
 *
 * It POSTs to `/entitlements/gift-codes/{code}/redeem` with
 * `{ channel_id, payment_source_id, gateway_checkout_context }`, calls the
 * callbacks, and also rejects on failure, so callers must handle both.
 */
const GiftActions = findByPropsLazy("redeemGiftCode");

export interface RedeemOptions {
    channelId?: string | null;
    paymentSource?: unknown;
    loadId?: string;
}

export interface RedeemArgs {
    code: string;
    options?: RedeemOptions;
    onRedeemed?: () => void;
    onError?: (error: unknown) => void;
}

export type RedeemGiftCode = (args: RedeemArgs) => unknown;

/**
 * Returns Discord's redeem action, or null when the webpack find failed.
 *
 * A failed lazy find leaves a proxy that throws on property access, so this
 * never lets that surface as a mystery crash at claim time.
 */
export function getRedeemGiftCode(): RedeemGiftCode | null {
    try {
        const action = (GiftActions as { redeemGiftCode?: unknown; } | undefined)?.redeemGiftCode;

        return typeof action === "function"
            ? action as RedeemGiftCode
            : null;
    } catch {
        return null;
    }
}
