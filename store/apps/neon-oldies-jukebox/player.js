import { useState, useEffect, useRef, useCallback } from 'react';

window.App = window.App || {};

// @section: player-hook
// One <audio> element for the whole app. status: idle | loading | playing | error
App.usePlayer = function () {
  const [station, setStation] = useState(() => App.store.get('last', null));
  const [status, setStatus] = useState('idle');
  const [volume, setVolumeState] = useState(() => {
    const v = Number(App.store.get('volume', 0.8));
    return v >= 0 && v <= 1 ? v : 0.8;
  });
  const audioRef = useRef(null);
  const session = useRef(0);
  const timer = useRef(null);
  if (!audioRef.current) {
    audioRef.current = new Audio();
    audioRef.current.preload = 'none';
    audioRef.current.volume = volume;
  }

  // iPhones ignore volume set by a web page, so the slider is hidden there.
  const [canSetVolume] = useState(() => {
    const probe = new Audio();
    probe.volume = 0.5;
    return probe.volume === 0.5 && !/iPhone|iPad|iPod/.test(navigator.userAgent);
  });

  const release = useCallback(() => {
    clearTimeout(timer.current);
    const audio = audioRef.current;
    audio.onplaying = audio.onwaiting = audio.onerror = audio.onended = audio.onpause = null;
    audio.pause();
    audio.removeAttribute('src');
    audio.load();
  }, []);

  const stop = useCallback(() => {
    session.current++;
    release();
    setStatus('idle');
  }, [release]);

  const play = useCallback((next) => {
    const id = ++session.current;
    release();
    setStation(next);
    setStatus('loading');
    App.store.set('last', next);
    const audio = audioRef.current;
    let index = 0;
    let reported = false;

    const attempt = () => {
      if (id !== session.current) return;
      clearTimeout(timer.current);
      if (index >= next.urls.length) {
        release();
        setStatus('error');
        return;
      }
      const url = next.urls[index++];
      let done = false;
      const fail = () => {
        if (done || id !== session.current) return;
        done = true;
        attempt();
      };
      const watch = () => {
        clearTimeout(timer.current);
        timer.current = setTimeout(fail, 14000);
      };
      audio.onerror = fail;
      audio.onended = fail;
      audio.onwaiting = () => { setStatus('loading'); watch(); };
      audio.onplaying = () => {
        clearTimeout(timer.current);
        setStatus('playing');
        if (!reported) { reported = true; App.reportPlay(next); }
      };
      // Paused from outside the page, such as headphones being unplugged.
      audio.onpause = () => { if (!audio.ended && !audio.error && !done && id === session.current) stop(); };
      audio.src = url;
      watch();
      audio.play().catch((err) => {
        if (id !== session.current || err.name === 'AbortError') return;
        if (err.name === 'NotAllowedError') stop(); else fail();
      });
    };
    attempt();
  }, [release, stop]);

  const setVolume = useCallback((v) => {
    audioRef.current.volume = v;
    setVolumeState(v);
    App.store.set('volume', v);
  }, []);

  useEffect(() => release, [release]);

  // @section: lock-screen
  useEffect(() => {
    if (!('mediaSession' in navigator)) return;
    const ms = navigator.mediaSession;
    if (station && window.MediaMetadata) {
      ms.metadata = new MediaMetadata({ title: station.name, artist: station.place, album: 'Neon Oldies Jukebox' });
    }
    ms.playbackState = status === 'playing' || status === 'loading' ? 'playing' : 'paused';
    try {
      ms.setActionHandler('play', () => station && play(station));
      ms.setActionHandler('pause', stop);
      ms.setActionHandler('stop', stop);
    } catch (e) { /* action not supported */ }
  }, [station, status, play, stop]);

  return { station, status, volume, canSetVolume, play, stop, setVolume };
};
