/*
 * Vencord, a Discord client mod
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { definePluginSettings } from "@api/Settings";
import definePlugin, { OptionType } from "@utils/types";
import { FluxDispatcher, UserStore } from "@webpack/common";

// Client-side only: changes how YOUR name looks on YOUR screen. Nobody else sees it.

const FIELDS = ["username", "globalName"] as const;
type Field = typeof FIELDS[number];
const REAL = Symbol.for("larpUsername.real");

const settings = definePluginSettings({
    username: {
        type: OptionType.STRING,
        description: "Fake username (the @handle). Leave empty to keep your real one.",
        default: "",
        onChange: () => refresh(),
    },
    displayName: {
        type: OptionType.STRING,
        description: "Fake display name. Leave empty to keep your real one.",
        default: "",
        onChange: () => refresh(),
    },
});

let proto: any = null;
const originals: Partial<Record<Field, PropertyDescriptor | undefined>> = {};

function fakeFor(field: Field): string {
    return (field === "username" ? settings.store.username : settings.store.displayName).trim();
}

function myId(): string | undefined {
    return UserStore.getCurrentUser()?.id;
}

/** Moves a user's own `username`/`globalName` fields into hidden storage so the prototype getter takes over. */
function adopt(user: any) {
    if (!user || typeof user !== "object") return;
    for (const f of FIELDS) {
        if (!Object.prototype.hasOwnProperty.call(user, f)) continue;
        const real = user[REAL] ??= {};
        real[f] = user[f];
        delete user[f];
    }
}

function release(user: any) {
    const real = user?.[REAL];
    if (!real) return;
    for (const f of FIELDS) if (f in real) user[f] = real[f];
    delete user[REAL];
}

function allUsers(): any[] {
    const users = UserStore.getUsers?.() ?? {};
    return Object.values(users);
}

function refresh() {
    // Make React re-render anything showing the current user.
    try {
        const me = UserStore.getCurrentUser();
        if (me) FluxDispatcher.dispatch({ type: "CURRENT_USER_UPDATE", user: me });
    } catch { }
}

function onUserEvent() {
    const me = myId();
    if (!me) return;
    adopt(UserStore.getUser(me));
}

export default definePlugin({
    name: "LarpUsername",
    description: "Change your username and display name to anything. Only you can see it.",
    authors: [{ name: "tommfr38", id: 936649721055948850n }],
    settings,

    start() {
        const me = UserStore.getCurrentUser();
        if (!me) return;
        proto = Object.getPrototypeOf(me);

        for (const f of FIELDS) {
            originals[f] = Object.getOwnPropertyDescriptor(proto, f);
            Object.defineProperty(proto, f, {
                configurable: true,
                get() {
                    const fake = fakeFor(f);
                    if (fake && this.id === myId()) return fake;
                    return this[REAL]?.[f];
                },
                set(v) {
                    (this[REAL] ??= {})[f] = v;
                },
            });
        }

        allUsers().forEach(adopt);
        adopt(me);
        FluxDispatcher.subscribe("CURRENT_USER_UPDATE", onUserEvent);
        FluxDispatcher.subscribe("USER_UPDATE", onUserEvent);
        refresh();
    },

    stop() {
        FluxDispatcher.unsubscribe("CURRENT_USER_UPDATE", onUserEvent);
        FluxDispatcher.unsubscribe("USER_UPDATE", onUserEvent);
        allUsers().forEach(release);
        if (proto) {
            for (const f of FIELDS) {
                const d = originals[f];
                if (d) Object.defineProperty(proto, f, d);
                else delete proto[f];
            }
        }
        proto = null;
        refresh();
    },
});
