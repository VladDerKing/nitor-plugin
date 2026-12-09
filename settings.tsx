/*
Nitor Plugin — Equicord / Vencord userplugin
I am not responsible for any damage caused by this plugin; use at your own risk
Vencord does not endorse/support this plugin (Works with Equicord as well)
See README for configuration and support
https://github.com/nitor-project/nitor-plugin
*/

import { definePluginSettings } from "@api/Settings";
import { Button } from "@components/Button";
import { Logger } from "@utils/Logger";
import { OptionType } from "@utils/types";
import { showToast } from "@webpack/common";

import { checkWiring, formatWiringReport } from "./diagnostics";
import { sendCodeForwardWebhook, sendTestWebhook } from "./webhook";

export const DEFAULT_REDEEM_DELAY_MS = 1000;
export const DEFAULT_MAX_QUEUE_SIZE = 25;

const logger = new Logger("NitorPlugin");

const ID_LIST_HINT = "Comma or space separated IDs. Leave empty to allow everything.";

function getToastErrorMessage(error: unknown) {
    return error instanceof Error
        ? error.message
        : "Failed to send test webhook.";
}

function TestWebhookButton() {
    const { webhookUrl } = settings.use(["webhookUrl"]);
    const disabled = webhookUrl.trim().length === 0;

    return (
        <Button
            disabled={disabled}
            onClick={() => {
                void sendTestWebhook(webhookUrl)
                    .then(() => {
                        showToast({ text: "Test webhook sent successfully.", variant: "success" });
                    })
                    .catch((error: unknown) => {
                        showToast({ text: getToastErrorMessage(error), variant: "critical" });
                    });
            }}
        >
            Send Test Webhook
        </Button>
    );
}

function TestForwardWebhookButton() {
    const { forwardWebhookUrl } = settings.use(["forwardWebhookUrl"]);
    const disabled = forwardWebhookUrl.trim().length === 0;

    return (
        <Button
            disabled={disabled}
            onClick={() => {
                void sendCodeForwardWebhook(forwardWebhookUrl, "testcode0000000000")
                    .then(() => {
                        showToast({ text: "Forward webhook sent. Check the target channel for the fake gift link.", variant: "success" });
                    })
                    .catch((error: unknown) => {
                        showToast({ text: getToastErrorMessage(error), variant: "critical" });
                    });
            }}
        >
            Send Test Forward
        </Button>
    );
}

function CheckWiringButton() {
    return (
        <Button
            onClick={() => {
                const report = checkWiring();
                const text = formatWiringReport(report);
                logger.log(`Wiring check:\n${text}`);

                const missing = report.checks.filter(check => !check.ok);

                if (missing.length === 0) {
                    showToast({ text: "NitorPlugin is wired up. Redeeming should work.", variant: "success" });
                    return;
                }

                showToast({
                    text: `${missing.map(check => check.label).join(", ")} missing. See the console for details.`,
                    variant: report.ok ? "default" : "critical",
                    duration: 6000
                });
            }}
        >
            Check wiring
        </Button>
    );
}

export const settings = definePluginSettings({
    checkWiring: {
        type: OptionType.COMPONENT,
        description: "Check that the parts of Discord this plugin borrows are still there. Runs locally and sends nothing.",
        component: CheckWiringButton
    },
    redeemOnMainAccount: {
        type: OptionType.BOOLEAN,
        description: "Redeem gift codes on a different account instead of the one running this client. Requires the main account token below.",
        default: false,
        restartNeeded: false
    },
    mainAccountToken: {
        type: OptionType.STRING,
        description: "Token of the account to redeem gift codes on. Only used when 'Redeem on main account' is enabled. Stored in plaintext in Vencord settings.",
        default: "",
        restartNeeded: false
    },
    ignoreOwnGiftLinks: {
        type: OptionType.BOOLEAN,
        description: "Do not redeem gift links from messages sent by you.",
        default: false,
        restartNeeded: false
    },
    verifyBeforeRedeem: {
        type: OptionType.BOOLEAN,
        description: "Check the code with Discord before redeeming it, and skip codes that are invalid or already used up. Costs one extra request, so redeems are slightly slower.",
        default: false,
        restartNeeded: false
    },
    redeemDelayMs: {
        type: OptionType.NUMBER,
        description: "Minimum milliseconds between two redeem attempts. The first redeem is always immediate. 0 disables the delay.",
        default: DEFAULT_REDEEM_DELAY_MS,
        restartNeeded: false
    },
    maxQueueSize: {
        type: OptionType.NUMBER,
        description: "Maximum codes waiting in the queue. Extra codes are dropped instead of piling up.",
        default: DEFAULT_MAX_QUEUE_SIZE,
        restartNeeded: false
    },
    allowedGuildIds: {
        type: OptionType.STRING,
        description: `Only redeem codes posted in these servers. ${ID_LIST_HINT} Setting this also stops DM codes, because DMs have no server ID.`,
        default: "",
        restartNeeded: false
    },
    blockedGuildIds: {
        type: OptionType.STRING,
        description: `Never redeem codes posted in these servers. ${ID_LIST_HINT}`,
        default: "",
        restartNeeded: false
    },
    allowedChannelIds: {
        type: OptionType.STRING,
        description: `Only redeem codes posted in these channels. ${ID_LIST_HINT}`,
        default: "",
        restartNeeded: false
    },
    blockedChannelIds: {
        type: OptionType.STRING,
        description: `Never redeem codes posted in these channels. ${ID_LIST_HINT}`,
        default: "",
        restartNeeded: false
    },
    allowedUserIds: {
        type: OptionType.STRING,
        description: `Only redeem codes posted by these users. ${ID_LIST_HINT}`,
        default: "",
        restartNeeded: false
    },
    blockedUserIds: {
        type: OptionType.STRING,
        description: `Never redeem codes posted by these users. ${ID_LIST_HINT}`,
        default: "",
        restartNeeded: false
    },
    webhookUrl: {
        type: OptionType.STRING,
        description: "Discord webhook URL to notify after each redeem attempt, like https://discord.com/api/webhooks/... Only https Discord webhook URLs are accepted. Leave empty to disable.",
        default: "",
        restartNeeded: false
    },
    testWebhook: {
        type: OptionType.COMPONENT,
        description: "Send a test message to the configured webhook.",
        component: TestWebhookButton
    },
    forwardWebhookUrl: {
        type: OptionType.STRING,
        description: "Discord webhook URL that posts every found gift code as a chat message (https://discord.gift/CODE). Point this at a private channel your main account's plugin is watching so it redeems the code there. Only https Discord webhook URLs are accepted. Leave empty to disable.",
        default: "",
        restartNeeded: false
    },
    forwardOnly: {
        type: OptionType.BOOLEAN,
        description: "When the forward webhook is set, do not also redeem the code on this client. Use this on the scanner account so only the main account redeems.",
        default: false,
        restartNeeded: false
    },
    testForwardWebhook: {
        type: OptionType.COMPONENT,
        description: "Post a fake gift link to the forward webhook so you can confirm your main account's plugin picks it up. The link code is not real, so no claim will succeed.",
        component: TestForwardWebhookButton
    }
});
