// SPDX-License-Identifier: MPL-2.0
import * as git from 'isomorphic-git';
import {GitPanelError} from './filesystem.js';

/** The name and email a commit records. */
export type GitAuthor = {name: string; email: string};

// The author a person typed in the commit form, kept in this browser only. Git's own settings stay unchanged.
const authorStorageKey = 'twgit-commit-author';

/** The same rule the commit applies to an author it is given. */
export const isValidAuthor = (author: GitAuthor) => {
    const name = author.name.trim(), email = author.email.trim();
    return !!name && !/[\r\n<>\u0000]/u.test(name + email) && /^[^\s@]+@[^\s@]+$/u.test(email);
};

export function readSavedAuthor(): GitAuthor {
    try {
        const saved = JSON.parse(globalThis.localStorage?.getItem(authorStorageKey) ?? 'null');
        if (saved && typeof saved.name === 'string' && typeof saved.email === 'string') return {name: saved.name, email: saved.email};
    } catch {}
    return {name: '', email: ''};
}

export function saveAuthor(author: GitAuthor) {
    try {globalThis.localStorage?.setItem(authorStorageKey, JSON.stringify({name: author.name, email: author.email}));} catch {}
}

/** The typed author, only when a commit would accept it. */
export function savedCommitAuthor(): GitAuthor | undefined {
    const {name, email} = readSavedAuthor();
    return isValidAuthor({name, email}) ? {name: name.trim(), email: email.trim()} : undefined;
}

/** An explicit author is used as given. Otherwise the repository's settings come first and the fallback fills what they lack. */
export async function commitAuthor(options: Omit<Parameters<typeof git.getConfig>[0], 'path'>, fallback?: GitAuthor,
    explicit = false): Promise<GitAuthor> {
    if (explicit) {
        if (!fallback?.name || !fallback.email || !isValidAuthor(fallback)) throw new GitPanelError('author');
        return {name: fallback.name.trim(), email: fallback.email.trim()};
    }
    const configured = async (path: string) => {
        const value = await git.getConfig({...options, path});
        return typeof value === 'string' && value.trim() ? value : undefined;
    };
    const name = await configured('user.name') ?? fallback?.name?.trim();
    const email = await configured('user.email') ?? fallback?.email?.trim();
    if (!name || !email) throw new GitPanelError('author');
    return {name, email};
}
