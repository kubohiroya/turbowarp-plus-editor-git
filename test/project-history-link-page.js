// Mounts the Git panel of a host that can write, then shows a history from a link, which can only be read.
import {Buffer} from 'buffer';
import React from 'react';
import {render} from 'react-dom';
import {attachProjectHistoryLink, mountGitPanel, renderBranchButton, renderHistoryView, showRepository} from '../dist/index.js';
import gitStyle from '../dist/style.css';
import windowsStyle from '@kubohiroya/turbowarp-plus-editor-windows/styles.css';

const style = windowsStyle + gitStyle;
globalThis.Buffer ??= Buffer;

globalThis.openHistory = files => {
    document.head.append(Object.assign(document.createElement('style'), {textContent: style}));
    const vm = {};
    const bar = Object.assign(document.createElement('div'), {id: 'menu-bar'});
    (document.getElementById('workspace') ?? document.body.firstElementChild).replaceWith(bar);
    const side = Object.assign(document.createElement('aside'), {id: 'side'});
    bar.after(side);
    render(renderBranchButton(React.createElement, {vm, locale: 'en'}), bar);
    render(renderHistoryView(React.createElement, {vm, locale: 'en'}), side);
    const hostListeners = new Set();
    mountGitPanel({vm, document, host: {
        openProject: async () => 'cancelled', isProjectDirty: () => false, isProjectRunning: () => false,
        projectDirectory: () => null, localWrite: {}, restoreProjectVersions: true, openFolder() {}, saveProjectFiles: async () => {},
        subscribe(listener) {hostListeners.add(listener); return () => hostListeners.delete(listener);}
    }});
    globalThis.loadAnotherProject = () => {for (const listener of [...hostListeners]) listener('loaded');};
    const listeners = new Set();
    let state = 'NOT_LOADED';
    globalThis.requests = [];
    globalThis.setProjectState = value => {state = value; for (const listener of [...listeners]) listener();};
    attachProjectHistoryLink({
        page: 'https://editor.test/editor.html?project_url=https://editor.test/star.sb3&history_url=https://editor.test/star-history.zip',
        projectState: () => state,
        subscribe(listener) {listeners.add(listener); return () => listeners.delete(listener);},
        async fetchProject(url) {requests.push(url); return new Response('zip');},
        // Stands in for the host's JSZip.
        zip: {loadAsync: async () => ({files: Object.fromEntries(files.map(([name, bytes]) =>
            [name, {name, dir: false, date: new Date(0), async: async () => new Uint8Array(bytes)}]))})},
        show: root => showRepository(vm, root)
    });
};
