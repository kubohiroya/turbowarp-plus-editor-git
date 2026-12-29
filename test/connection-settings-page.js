import React, {useReducer, useState} from 'react';
import {render} from 'react-dom';
import {ConnectionSettings, GitConnectionPreferences} from '../src/connection-settings.tsx';
import gitStyle from '../dist/style.css';
import windowsStyle from '@kubohiroya/turbowarp-plus-editor-windows/styles.css';

// The host loads the shared dialog frame's stylesheet beside the panel's.
const style = windowsStyle + gitStyle;

document.head.append(Object.assign(document.createElement('style'), {textContent: style}));

const origin = 'https://github.com/fixture/project';
let renderPort;
const host = document.createElement('div');
document.body.append(host);

globalThis.mountConnectionSettings = ({dialog, modes = ['desktop', 'cloudflare'],
    methods = ['fine-grained-pat', 'git-credential-helper'], connected = false,
    status = connected ? 'connected' : 'disconnected', locale = 'en', authorize = false, projectName, reviewRequest, restore = false} = {}) => {
    const calls = [];
    let remainingFailures = 0;
    let failure = 'FIXTURE_CONNECTION_FAILED';
    let methodList = methods;
    let mode = status === 'disconnected' ? null : modes[0];
    let state = status === 'connected' ? {status, account: {login: 'fixture'}} : {status};
    let authorization;
    let startAuthorization;
    const readOrigin = async () => origin;
    const port = {
        modes,
        getView: () => ({mode, state, authorization,
            ...authorize && {proxyOrigin: 'https://keybroker-dev.fixture.workers.dev'}}),
        async select(next) {
            calls.push(['select', next]);
            mode = next;
        },
        canRestoreDesktop: restore,
        async restoreDesktop(...args) {calls.push(['restore', ...args]);},
        async getDesktopAuthMethods() {return methodList;},
        async connect(...args) {
            calls.push(['connect', ...args]);
            if (remainingFailures) {
                remainingFailures--;
                throw new Error(failure);
            }
            if (authorize) {
                state = {status: 'connecting'};
                await new Promise(resolve => {startAuthorization = resolve;});
                authorization = mode === 'desktop' ? {url: 'https://github.com/login/device', userCode: 'ABCD-1234'} :
                    {url: 'https://github.com/login/oauth/authorize?client_id=fixture&state=fixture'};
                return;
            }
            state = {status: 'connected', account: {login: 'fixture'}};
        },
        async disconnect() {
            calls.push(['disconnect', mode]);
            state = {status: 'disconnected'};
        },
        async refresh() {},
        async getSession() {return null;}
    };
    globalThis.connectionFixture = {
        calls,
        startAuthorization() {startAuthorization();},
        completeAuthorization() {
            state = {status: 'connected', account: {login: 'fixture'}};
            authorization = undefined;
        },
        failNext(code = 'FIXTURE_CONNECTION_FAILED') {remainingFailures++; failure = code;},
        replaceMethods(next) {
            methodList = next;
            // The real host supplies a new settings object when switching repositories.
            renderPort({...port});
        }
    };
    function Harness() {
        const [open, setOpen] = useState(true);
        const [busy, setBusy] = useState(false);
        const [settings, setSettings] = useState(port);
        const [, redraw] = useReducer(n => n + 1, 0);
        const [reading, setReading] = useState(false);
        globalThis.setPanelReading = setReading;
        renderPort = setSettings;
        if (!open) return null;
        const onClose = () => setOpen(false);
        return dialog === 'preferences' ?
            React.createElement(GitConnectionPreferences, {view: window, modes, locale, onClose}) :
            React.createElement(ConnectionSettings, {view: window, settings, locale, readOrigin: reading ? undefined : readOrigin, projectName, reviewRequest,
                busy, setBusy, onChange: redraw, onClose});
    }
    render(React.createElement(Harness), host);
};
