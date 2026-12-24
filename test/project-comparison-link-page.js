// Runs in the minimal editor runtime: a link's comparison, drawn by the real Scratch Blocks.
import {attachProjectComparisonLink, createScratchBlocksDiffRenderer} from '../dist/index.js';
import gitStyle from '../dist/style.css';
import windowsStyle from '@kubohiroya/turbowarp-plus-editor-windows/styles.css';

const style = windowsStyle + gitStyle;

globalThis.openLink = async ({search, responses, locale = 'en'}) => {
    const runtime = await EditorRuntime.start(document.getElementById('workspace'), {locale});
    document.head.append(Object.assign(document.createElement('style'), {textContent: style}));
    const renderBlock = createScratchBlocksDiffRenderer({getBlockly: runtime.getBlockly, deserializeBlocks: runtime.deserializeBlocks,
        createBlockContainer: runtime.createBlockContainer, showUnregisteredBlocks: true, locale});
    const listeners = new Set();
    let state = 'NOT_LOADED';
    globalThis.requests = [];
    globalThis.setProjectState = value => {
        state = value;
        for (const listener of [...listeners]) listener();
    };
    globalThis.subscribers = () => listeners.size;
    globalThis.attachment = attachProjectComparisonLink(document, {
        search, renderBlock, locale, projectState: () => state,
        subscribe(listener) {
            listeners.add(listener);
            return () => listeners.delete(listener);
        },
        async fetchProject(url) {
            requests.push(url);
            return url in responses ? new Response(responses[url]) : new Response('missing', {status: 404});
        },
        // An SB3 is recognized by its ZIP signature; this stands in for the host's JSZip.
        zip: {loadAsync: async bytes => ({file: name => name === 'project.json' ?
            {async: async () => new TextDecoder().decode(bytes).slice(2)} : null})}
    });
};
