/*
Nitor Plugin — Equicord / Vencord userplugin
I am not responsible for any damage caused by this plugin; use at your own risk
Vencord does not endorse/support this plugin (Works with Equicord as well)
See README for configuration and support
https://github.com/nitor-project/nitor-plugin
*/

import { Constants } from "@webpack/common";

import { getRedeemGiftCode } from "./giftActions";

export interface WiringCheck {
    label: string;
    ok: boolean;
    detail: string;
}

export interface WiringReport {
    /** False when anything the redeem path needs is missing. */
    ok: boolean;
    checks: WiringCheck[];
}

function hasRedeemAction(): WiringCheck {
    const found = getRedeemGiftCode() !== null;

    return {
        label: "Redeem action",
        ok: found,
        detail: found
            ? "Discord's redeemGiftCode was found."
            : "redeemGiftCode was not found. Discord changed its internals, so the plugin cannot redeem."
    };
}

function hasResolveEndpoint(): WiringCheck {
    let found = false;
    try {
        found = typeof (Constants as any)?.Endpoints?.GIFT_CODE_RESOLVE === "function";
    } catch {
        found = false;
    }

    return {
        label: "Gift lookup endpoint",
        ok: found,
        detail: found
            ? "GIFT_CODE_RESOLVE was found."
            : "GIFT_CODE_RESOLVE is missing. Redeeming still works, but gift names and 'Verify before redeem' do not."
    };
}

function hasNativeWebhook(): WiringCheck {
    let found = false;
    try {
        const native = (globalThis as any).VencordNative?.pluginHelpers?.NitorPlugin;
        found = typeof native?.sendWebhook === "function";
    } catch {
        found = false;
    }

    return {
        label: "Webhook helper",
        ok: found,
        detail: found
            ? "The desktop helper is loaded."
            : "The desktop helper is missing. Webhook notifications need the desktop app, not the browser."
    };
}

/**
 * Reports whether the pieces this plugin borrows from Discord are present.
 * Only local type checks, so it sends no requests.
 */
export function checkWiring(): WiringReport {
    const checks = [
        hasRedeemAction(),
        hasResolveEndpoint(),
        hasNativeWebhook()
    ];

    // Only the redeem action is required; the other two degrade features.
    return {
        ok: checks[0].ok,
        checks
    };
}

export function formatWiringReport(report: WiringReport) {
    return report.checks
        .map(({ label, ok, detail }) => `${ok ? "OK" : "MISSING"} - ${label}: ${detail}`)
        .join("\n");
}
