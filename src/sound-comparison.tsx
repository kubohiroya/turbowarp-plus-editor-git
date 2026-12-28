import React, {useEffect, useRef, useState} from 'react';
import {playableWave, soundType} from './playable-sound.js';
import type {ProjectAssetLoader, ProjectVersion} from './project-assets.js';

const messages = {
    en: {before: 'Before', after: 'After', play: 'Play', stop: 'Stop', loading: 'Loading…', absent: 'Not in this version',
        unavailable: 'The sound file could not be read.', unplayable: 'This browser cannot play this sound.', seconds: '{count} s'},
    ja: {before: '変更前', after: '変更後', play: '再生', stop: '停止', loading: '読み込み中…', absent: 'この版にはありません',
        unavailable: '音のファイルを読み込めませんでした。', unplayable: 'このブラウザーでは、この音を再生できません。', seconds: '{count} 秒'}
};

export interface SoundVersion {name: string; md5ext?: string; rate?: number; sampleCount?: number}
type Playback = {version: ProjectVersion; status: 'loading' | 'playing'};

/** Plays the sound of each version, one at a time. Nothing is read before the first play. */
export function SoundComparison({sounds, loadAsset, locale}: {
    sounds: Partial<Record<ProjectVersion, SoundVersion>>; loadAsset: ProjectAssetLoader; locale: string;
}) {
    const labels = messages[locale.startsWith('ja') ? 'ja' : 'en'];
    const [playback, setPlayback] = useState<Playback>();
    const [problems, setProblems] = useState<Partial<Record<ProjectVersion, 'unavailable' | 'unplayable'>>>({});
    /** Ends the current sound and frees its object URL. */
    const release = useRef(() => {});
    const sources = [sounds.before?.md5ext, sounds.after?.md5ext].join('/');
    useEffect(() => {
        setPlayback(undefined);
        setProblems({});
        return () => release.current();
    }, [sources, loadAsset]);

    const stop = () => {
        release.current();
        setPlayback(undefined);
    };
    const play = async (version: ProjectVersion, md5ext: string) => {
        release.current();
        const controller = new AbortController();
        const audio = new Audio();
        let url: string | undefined;
        const end = () => {
            controller.abort();
            audio.pause();
            audio.removeAttribute('src');
            if (url) URL.revokeObjectURL(url);
            url = undefined;
        };
        release.current = end;
        const {signal} = controller;
        const finish = (problem?: 'unavailable' | 'unplayable') => {
            if (signal.aborted) return;
            end();
            setPlayback(undefined);
            if (problem) setProblems(current => ({...current, [version]: problem}));
        };
        setPlayback({version, status: 'loading'});
        setProblems(current => ({...current, [version]: undefined}));
        const type = soundType(md5ext);
        if (!type) return finish('unplayable');
        const blob = await loadAsset({version, md5ext, signal}).catch(() => null);
        if (signal.aborted) return;
        if (!blob) return finish('unavailable');
        const bytes = new Uint8Array(await blob.arrayBuffer());
        if (signal.aborted) return;
        url = URL.createObjectURL(new Blob([type === 'audio/wav' ? playableWave(bytes) : bytes], {type}));
        audio.addEventListener('ended', () => finish());
        audio.src = url;
        try {
            await audio.play();
            if (!signal.aborted) setPlayback({version, status: 'playing'});
        } catch {
            finish('unplayable');
        }
    };
    return <div className="twgit-element-pictures">{(['before', 'after'] as const).map(version => {
        const sound = sounds[version];
        const active = playback?.version === version ? playback.status : undefined;
        const seconds = sound?.rate && sound.sampleCount ? sound.sampleCount / sound.rate : undefined;
        const problem = problems[version];
        return <figure key={version} className="twgit-element-picture" data-sound-version={version}>
            <figcaption>{labels[version]}{sound && `: ${sound.name}`}
                {seconds !== undefined && <small> {labels.seconds.replace('{count}', seconds.toFixed(seconds < 10 ? 2 : 1))}</small>}</figcaption>
            {!sound?.md5ext ? <p>{labels.absent}</p> : <button type="button"
                aria-label={`${labels[active ? 'stop' : 'play']}: ${labels[version]}`}
                onClick={() => active ? stop() : void play(version, sound.md5ext!)}>
                <span aria-hidden="true">{active ? '■' : '▶'}</span> {labels[active ? 'stop' : 'play']}</button>}
            {active === 'loading' && <p role="status">{labels.loading}</p>}
            {problem && <p role="alert">{labels[problem]}</p>}
        </figure>;
    })}</div>;
}
