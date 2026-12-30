// Mounts the Git panel with the branch button beside it and the history view at the side, on a directory dropped by the test.
import {Buffer} from 'buffer';
import React from 'react';
import {render} from 'react-dom';
import {followExplorerGit, GitFileMenu, mountGitPanel, renderBranchButton, renderHistoryView} from '../dist/index.js';
import gitStyle from '../dist/style.css';
import windowsStyle from '@kubohiroya/turbowarp-plus-editor-windows/styles.css';

// The host loads the shared dialog frame's stylesheet beside the panel's.
const style = windowsStyle + gitStyle;

// isomorphic-git expects the Buffer the Editor provides.
globalThis.Buffer ??= Buffer;
let directory;
for (const type of ['dragenter', 'dragover', 'drop']) window.addEventListener(type, async event => {
    event.preventDefault();
    event.stopImmediatePropagation();
    if (type === 'drop') {
        directory = await event.dataTransfer.items[0].getAsFileSystemHandle();
        window.directoryReady = directory?.kind === 'directory';
    }
}, {capture: true});
window.showDirectoryPicker = async () => directory;

globalThis.mountEntry = ({locale, writable, panelFirst, connection, folders, deviceFolders, reopens, unified, proxyOrigin}) => {
    document.head.append(Object.assign(document.createElement('style'), {textContent: style}));
    document.body.style.cssText = 'margin: 0; background: Canvas; font: 12px/1.5 system-ui, sans-serif';
    const bar = Object.assign(document.createElement('div'), {id: 'menu-bar'});
    bar.style.cssText = 'display: flex; justify-content: flex-end; height: 3rem; padding: 0 12px; color: #fff; background: hsl(215, 100%, 65%)';
    (document.getElementById('workspace') ?? document.body.firstElementChild).replaceWith(bar);
    const side = Object.assign(document.createElement('aside'), {id: 'side'});
    side.style.cssText = 'width: 280px';
    bar.after(side);
    const vm = {};
    globalThis.host = {dirty: false, opened: null, browserFolder: 0};
    let connectionState = {status: 'disconnected'};
    let notify;
    const mount = () => mountGitPanel({vm, document, host: {
        // A host that reopens the project as the project folder does: while it loads, no folder is open, so the host
        // unbinds Git, and binds it again once the folder is back.
        openProject: async () => {
            if (!reopens) return 'cancelled';
            host.opened = null;
            notify?.('folder');
            globalThis.panel.clearRepository();
            await new Promise(resolve => setTimeout(resolve, 50));
            host.opened = directory;
            notify?.('folder');
            void globalThis.panel.selectRepository(directory, directory);
            host.reopened = (host.reopened ?? 0) + 1;
            return 'opened';
        },
        isProjectDirty: () => host.dirty, isProjectRunning: () => false,
        subscribe(listener) {
            notify = listener;
            return () => {notify = undefined;};
        },
        ...writable ? {localWrite: {}} : {},
        // A host with its own folder commands: opening the dropped directory binds the panel to its repository.
        ...folders ? {
            projectDirectory: () => host.opened,
            openFolder() {
                host.opened = directory;
                notify?.('folder');
                void globalThis.panel.selectRepository(directory, directory);
            },
            openBrowserFolder() {host.browserFolder++;},
            ...deviceFolders === false ? {deviceFolders: false} : {}
        } : {},
        // A GitHub connection, enough to show where Git is set up. It connects only with a proxy to reach.
        ...connection ? {connectionSettings: {modes: ['cloudflare'], getView: () => ({mode: 'cloudflare', state: connectionState}),
            async select() {}, async connect() {if (proxyOrigin) connectionState = {status: 'connected', account: {login: 'fixture'}};},
            async refresh() {}, async disconnect() {},
            ...proxyOrigin ? {getSession: async () => ({connection: {mode: 'desktop', proxyOrigin}, bearer: 'fixture-write', expiresAt: Date.now() + 600_000})} : {},
            ...unified ? {openAccountSettings: language => {host.accountSettings = (host.accountSettings ?? []).concat(language);}} : {}}} : {}}});
    host.setDirty = dirty => {host.dirty = dirty; notify?.('changed');};
    host.setConnectionStatus = status => {
        connectionState = status === 'connected' ? {status, account: {login: 'fixture'}} : {status};
        notify?.('loaded');
    };
    // The button may be rendered before or after the panel is mounted.
    if (panelFirst) globalThis.panel = mount();
    render(renderBranchButton(React.createElement, {vm, locale}), bar);
    render(renderHistoryView(React.createElement, {vm, locale}), side);
    if (!panelFirst) globalThis.panel = mount();
    // The project explorer's Git actions, given while the dropped directory is in the chosen repository.
    globalThis.followExplorer = () => followExplorerGit(vm, directory, actions => {globalThis.explorerGit = actions;});
    // The File menu's Git items, with stand-ins for the GUI's menu components.
    const fileMenu = Object.assign(document.createElement('div'), {id: 'file-menu'});
    document.body.append(fileMenu);
    const MenuSection = ({children}) => React.createElement('section', {'data-menu-section': ''}, children);
    const MenuItem = ({children}) => React.createElement('div', {'data-menu-item': ''}, children);
    render(React.createElement(GitFileMenu, {vm, locale, MenuItem, MenuSection, onRequestClose() {}}), fileMenu);
};
