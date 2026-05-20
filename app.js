/* ========================================
   SynChord — Application Logic
   Multi-Output Synchronized Audio Player
   ======================================== */

(function () {
    'use strict';

    // ─── State ───────────────────────────────────────────────
    const state = {
        mode: 'capture', // 'capture' or 'file'
        
        // Capture State
        captureStream: null,
        captureAudioEl: null,
        
        // File State
        audioFile: null,
        audioUrl: null,
        fileAudioEl: null,
        
        // Playback State (Shared)
        isPlaying: false,
        isMuted: false,
        volume: 0.8,
        repeat: false,
        
        // Output State
        outputs: new Map(), // deviceId -> { audio: HTMLAudioElement, enabled: boolean }
        devices: [],
        primaryAudio: null, // The audio element driving visualization and time
        
        // Web Audio API State
        audioContext: null,
        analyser: null,
        animationFrame: null,
        sourceNode: null,
        
        isSeeking: false,
    };

    // ─── DOM Elements ────────────────────────────────────────
    const $ = (sel) => document.querySelector(sel);
    const $$ = (sel) => document.querySelectorAll(sel);

    const els = {
        // Tabs
        tabCapture: $('#tab-capture'),
        tabFile: $('#tab-file'),
        sourceCapture: $('#source-capture'),
        sourceFile: $('#source-file'),
        
        // Capture Mode
        btnCapture: $('#btn-capture'),
        captureZone: $('#capture-zone'),
        captureActive: $('#capture-active'),
        captureSourceName: $('#capture-source-name'),
        btnStopCapture: $('#btn-stop-capture'),
        visualizer: $('#visualizer'),
        btnVolume: $('#btn-volume'),
        volumeIcon: $('#volume-icon'),
        muteIcon: $('#mute-icon'),
        volumeSlider: $('#volume-slider'),
        volumeValue: $('#volume-value'),
        
        // File Mode
        dropZone: $('#drop-zone'),
        fileInput: $('#file-input'),
        filePlaying: $('#file-playing'),
        trackName: $('#track-name'),
        trackMeta: $('#track-meta'),
        albumArt: $('#album-art'),
        btnChangeFile: $('#btn-change-file'),
        fileVisualizer: $('#file-visualizer'),
        progressBar: $('#progress-bar'),
        progressFill: $('#progress-fill'),
        progressHandle: $('#progress-handle'),
        timeCurrent: $('#time-current'),
        timeTotal: $('#time-total'),
        btnPlay: $('#btn-play'),
        playIcon: $('#play-icon'),
        pauseIcon: $('#pause-icon'),
        btnRepeat: $('#btn-repeat'),
        btnFileVolume: $('#btn-file-volume'),
        fileVolumeIcon: $('#file-volume-icon'),
        fileMuteIcon: $('#file-mute-icon'),
        fileVolumeSlider: $('#file-volume-slider'),
        fileVolumeValue: $('#file-volume-value'),
        
        // Devices
        permissionPrompt: $('#permission-prompt'),
        btnGrantPermission: $('#btn-grant-permission'),
        deviceList: $('#device-list'),
        btnRefreshDevices: $('#btn-refresh-devices'),
        syncStatus: $('#sync-status'),
        activeDeviceCount: $('#active-device-count'),
        compatNotice: $('#compat-notice'),
        btHelpToggle: $('#bt-help-toggle'),
        btHelpBody: $('#bt-help-body'),
    };

    // ─── Initialization ──────────────────────────────────────
    function init() {
        checkBrowserSupport();
        setupTabs();
        setupCaptureMode();
        setupFileMode();
        setupDeviceControls();
        setupVolumeControls();
    }

    function checkBrowserSupport() {
        if (!HTMLMediaElement.prototype.setSinkId) {
            els.compatNotice.innerHTML = `
                <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
                    <path d="M1 21h22L12 2 1 21zm12-3h-2v-2h2v2zm0-4h-2v-4h2v4z"/>
                </svg>
                <span><strong>Your browser doesn't support multi-device output.</strong> 
                Please use <strong>Google Chrome</strong> or <strong>Microsoft Edge</strong>.</span>
            `;
            els.compatNotice.style.borderColor = 'rgba(239, 71, 111, 0.3)';
            els.compatNotice.style.color = '#ef476f';
            els.compatNotice.style.background = 'rgba(239, 71, 111, 0.06)';
        }
    }

    // ─── Tabs ────────────────────────────────────────────────
    function setupTabs() {
        els.tabCapture.addEventListener('click', () => switchTab('capture'));
        els.tabFile.addEventListener('click', () => switchTab('file'));
    }

    function switchTab(mode) {
        if (state.mode === mode) return;
        
        // Stop current playback
        stopAll();
        
        state.mode = mode;
        
        // Update UI
        els.tabCapture.classList.toggle('active', mode === 'capture');
        els.tabFile.classList.toggle('active', mode === 'file');
        
        els.sourceCapture.classList.toggle('hidden', mode !== 'capture');
        els.sourceFile.classList.toggle('hidden', mode !== 'file');
    }

    // ─── Capture Mode ────────────────────────────────────────
    function setupCaptureMode() {
        els.btnCapture.addEventListener('click', startCapture);
        els.btnStopCapture.addEventListener('click', stopCapture);
    }

    async function startCapture() {
        try {
            els.btnCapture.disabled = true;
            els.btnCapture.innerHTML = 'Requesting access...';
            
            // Request display media with audio
            const stream = await navigator.mediaDevices.getDisplayMedia({
                video: true, // Required by most browsers even if we only want audio
                audio: {
                    echoCancellation: false,
                    noiseSuppression: false,
                    autoGainControl: false
                }
            });

            // Check if audio track exists
            const audioTracks = stream.getAudioTracks();
            if (audioTracks.length === 0) {
                stream.getTracks().forEach(t => t.stop());
                alert('No audio captured. Make sure to check the "Also share tab audio" checkbox in the permission dialog.');
                resetCaptureButton();
                return;
            }

            state.captureStream = stream;
            
            // Stop video track as we don't need it
            stream.getVideoTracks().forEach(t => t.stop());

            // Handle user stopping capture via browser UI
            stream.getTracks().forEach(track => {
                track.onended = () => {
                    if (state.captureStream === stream) stopCapture();
                };
            });
            
            // Get source name (usually 'System' or window title)
            const videoTrack = stream.getVideoTracks()[0];
            const label = videoTrack ? videoTrack.label : 'Browser Tab';
            els.captureSourceName.textContent = label;

            // Create base audio element for the stream
            state.captureAudioEl = new Audio();
            state.captureAudioEl.srcObject = stream;
            state.captureAudioEl.muted = true; // We don't play the base element directly to avoid echo if default device is selected

            // Update UI
            els.captureZone.classList.add('hidden');
            els.captureActive.classList.remove('hidden');
            
            // Rebuild outputs using the stream
            rebuildOutputs();
            
            // Auto play
            playAll();
            
            resetCaptureButton();

        } catch (err) {
            console.error('Error starting capture:', err);
            resetCaptureButton();
            if (err.name !== 'NotAllowedError') {
                alert('Could not start capture: ' + err.message);
            }
        }
    }

    function resetCaptureButton() {
        els.btnCapture.disabled = false;
        els.btnCapture.innerHTML = `
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z"></path>
                <path d="M19 10v2a7 7 0 0 1-14 0v-2"></path>
                <line x1="12" y1="19" x2="12" y2="23"></line>
                <line x1="8" y1="23" x2="16" y2="23"></line>
            </svg>
            Capture Tab Audio
        `;
    }

    function stopCapture() {
        if (state.captureStream) {
            state.captureStream.getTracks().forEach(track => track.stop());
            state.captureStream = null;
        }
        if (state.captureAudioEl) {
            state.captureAudioEl.srcObject = null;
            state.captureAudioEl = null;
        }
        
        stopAll();
        
        els.captureZone.classList.remove('hidden');
        els.captureActive.classList.add('hidden');
    }

    // ─── File Mode ───────────────────────────────────────────
    function setupFileMode() {
        const dz = els.dropZone;

        dz.addEventListener('click', () => els.fileInput.click());

        dz.addEventListener('dragover', (e) => {
            e.preventDefault();
            dz.classList.add('drag-over');
        });

        dz.addEventListener('dragleave', () => {
            dz.classList.remove('drag-over');
        });

        dz.addEventListener('drop', (e) => {
            e.preventDefault();
            dz.classList.remove('drag-over');
            const file = e.dataTransfer.files[0];
            if (file && file.type.startsWith('audio/')) {
                loadAudioFile(file);
            }
        });

        els.fileInput.addEventListener('change', (e) => {
            const file = e.target.files[0];
            if (file) loadAudioFile(file);
        });
        
        els.btnChangeFile.addEventListener('click', () => {
            stopAll();
            els.filePlaying.classList.add('hidden');
            els.dropZone.classList.remove('hidden');
        });
        
        setupFileControls();
        setupProgressBar();
    }

    function loadAudioFile(file) {
        stopAll();
        if (state.audioUrl) URL.revokeObjectURL(state.audioUrl);

        state.audioFile = file;
        state.audioUrl = URL.createObjectURL(file);

        // Update UI
        const name = file.name.replace(/\.[^/.]+$/, '');
        els.trackName.textContent = name;
        els.trackMeta.textContent = formatFileSize(file.size) + ' • ' + file.type.split('/')[1].toUpperCase();

        els.dropZone.classList.add('hidden');
        els.filePlaying.classList.remove('hidden');

        rebuildOutputs();
        
        // Auto play on load
        // setTimeout(playAll, 100); 
    }

    function setupFileControls() {
        els.btnPlay.addEventListener('click', togglePlayPause);
        els.btnRepeat.addEventListener('click', toggleRepeat);

        // Keyboard shortcuts
        document.addEventListener('keydown', (e) => {
            if (e.target.tagName === 'INPUT') return;
            if (state.mode !== 'file' || !state.primaryAudio) return;
            
            switch (e.code) {
                case 'Space':
                    e.preventDefault();
                    togglePlayPause();
                    break;
                case 'ArrowLeft':
                    e.preventDefault();
                    seekRelative(-5);
                    break;
                case 'ArrowRight':
                    e.preventDefault();
                    seekRelative(5);
                    break;
            }
        });
    }

    // ─── Playback & Sync ─────────────────────────────────────
    function rebuildOutputs() {
        // Destroy existing outputs
        state.outputs.forEach(output => {
            output.audio.pause();
            output.audio.src = '';
            output.audio.srcObject = null;
        });
        state.outputs.clear();
        state.primaryAudio = null;

        const isCapture = state.mode === 'capture';
        if (isCapture && !state.captureStream) return;
        if (!isCapture && !state.audioUrl) return;

        const enabledDevices = state.devices.filter(d => d.enabled);

        if (enabledDevices.length === 0) {
            const audio = createAudioElement('default');
            state.outputs.set('default', { audio, enabled: true });
            state.primaryAudio = audio;
        } else {
            enabledDevices.forEach((device, index) => {
                const audio = createAudioElement(device.deviceId);
                state.outputs.set(device.deviceId, { audio, enabled: true });
                if (index === 0) state.primaryAudio = audio;
            });
        }

        setupVisualization();
        updateSyncStatus();
    }

    function createAudioElement(deviceId) {
        const audio = new Audio();
        
        if (state.mode === 'capture') {
            audio.srcObject = state.captureStream;
        } else {
            audio.src = state.audioUrl;
            audio.loop = state.repeat;
        }
        
        audio.volume = state.volume;

        if (deviceId !== 'default' && audio.setSinkId) {
            audio.setSinkId(deviceId).catch(err => {
                console.warn(`Could not set sink ID for device ${deviceId}:`, err);
            });
        }

        // Only need these events for file mode
        if (state.mode === 'file') {
            audio.addEventListener('loadedmetadata', () => {
                if (state.primaryAudio === audio) {
                    els.timeTotal.textContent = formatTime(audio.duration);
                }
            });

            audio.addEventListener('ended', () => {
                if (state.primaryAudio === audio && !state.repeat) {
                    state.isPlaying = false;
                    updatePlayButton();
                    els.albumArt.classList.remove('spinning');
                }
            });
        }

        return audio;
    }

    function togglePlayPause() {
        if (!state.primaryAudio) return;
        if (state.isPlaying) {
            pauseAll();
        } else {
            playAll();
        }
    }

    async function playAll() {
        if (!state.primaryAudio) return;

        let targetTime = 0;
        if (state.mode === 'file') {
            targetTime = state.primaryAudio.currentTime;
        }

        const playPromises = [];
        state.outputs.forEach(output => {
            if (state.mode === 'file') {
                output.audio.currentTime = targetTime;
            }
            playPromises.push(output.audio.play().catch(err => console.warn('Play failed:', err)));
        });

        await Promise.allSettled(playPromises);

        state.isPlaying = true;
        
        if (state.mode === 'file') {
            updatePlayButton();
            els.albumArt.classList.add('spinning');
            startProgressUpdate();
        }
        
        startVisualization();
    }

    function pauseAll() {
        state.outputs.forEach(output => {
            output.audio.pause();
        });

        state.isPlaying = false;
        
        if (state.mode === 'file') {
            updatePlayButton();
            els.albumArt.classList.remove('spinning');
            stopProgressUpdate();
        }
        
        stopVisualization();
    }

    function stopAll() {
        pauseAll();
        if (state.mode === 'file') {
            state.outputs.forEach(output => {
                output.audio.currentTime = 0;
            });
            updateProgress(0);
            els.timeCurrent.textContent = '0:00';
        }
    }

    function seekTo(time) {
        if (state.mode !== 'file') return;
        state.outputs.forEach(output => {
            output.audio.currentTime = time;
        });
    }

    function seekRelative(seconds) {
        if (state.mode !== 'file' || !state.primaryAudio) return;
        const newTime = Math.max(0, Math.min(
            state.primaryAudio.duration || 0,
            state.primaryAudio.currentTime + seconds
        ));
        seekTo(newTime);
    }

    function toggleRepeat() {
        state.repeat = !state.repeat;
        els.btnRepeat.classList.toggle('active', state.repeat);
        if (state.mode === 'file') {
            state.outputs.forEach(output => {
                output.audio.loop = state.repeat;
            });
        }
    }

    function updatePlayButton() {
        els.playIcon.classList.toggle('hidden', state.isPlaying);
        els.pauseIcon.classList.toggle('hidden', !state.isPlaying);
        els.btnPlay.title = state.isPlaying ? 'Pause' : 'Play';
    }

    // ─── File Progress Bar ───────────────────────────────────
    let progressInterval = null;

    function setupProgressBar() {
        const bar = els.progressBar;
        let isDragging = false;

        const updatePosition = (e) => {
            if (!state.primaryAudio || !state.primaryAudio.duration) return;
            const rect = bar.getBoundingClientRect();
            // Handle touch or mouse event
            const clientX = e.touches ? e.touches[0].clientX : e.clientX;
            const percent = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
            seekTo(percent * state.primaryAudio.duration);
            updateProgress(percent * 100);
        };

        const startDrag = (e) => {
            isDragging = true;
            state.isSeeking = true;
            updatePosition(e);
        };

        const stopDrag = () => {
            if (isDragging) {
                isDragging = false;
                state.isSeeking = false;
            }
        };

        bar.addEventListener('mousedown', startDrag);
        bar.addEventListener('touchstart', startDrag, {passive: true});
        
        document.addEventListener('mousemove', e => { if (isDragging) updatePosition(e); });
        document.addEventListener('touchmove', e => { if (isDragging) updatePosition(e); }, {passive: true});
        
        document.addEventListener('mouseup', stopDrag);
        document.addEventListener('touchend', stopDrag);
    }

    function startProgressUpdate() {
        stopProgressUpdate();
        progressInterval = setInterval(() => {
            if (!state.primaryAudio || state.isSeeking) return;
            const current = state.primaryAudio.currentTime;
            const duration = state.primaryAudio.duration || 0;
            const percent = duration ? (current / duration) * 100 : 0;
            
            updateProgress(percent);
            els.timeCurrent.textContent = formatTime(current);

            // Resync logic
            resyncOutputs();
        }, 100);
    }

    function stopProgressUpdate() {
        if (progressInterval) {
            clearInterval(progressInterval);
            progressInterval = null;
        }
    }

    function updateProgress(percent) {
        els.progressFill.style.width = percent + '%';
    }

    function resyncOutputs() {
        if (!state.primaryAudio || !state.isPlaying || state.mode !== 'file') return;
        const targetTime = state.primaryAudio.currentTime;
        const DRIFT_THRESHOLD = 0.15; // 150ms

        state.outputs.forEach((output, deviceId) => {
            if (output.audio === state.primaryAudio) return;
            const drift = Math.abs(output.audio.currentTime - targetTime);
            if (drift > DRIFT_THRESHOLD) {
                output.audio.currentTime = targetTime;
                console.log(`Resynced device ${deviceId}, drift was ${drift.toFixed(3)}s`);
            }
        });
    }

    // ─── Volume ──────────────────────────────────────────────
    function setupVolumeControls() {
        // Shared volume state, update both UIs
        const handleVolumeChange = (e) => {
            const vol = parseInt(e.target.value) / 100;
            setVolume(vol);
        };

        els.volumeSlider.addEventListener('input', handleVolumeChange);
        els.fileVolumeSlider.addEventListener('input', handleVolumeChange);

        els.btnVolume.addEventListener('click', toggleMute);
        els.btnFileVolume.addEventListener('click', toggleMute);
    }

    function setVolume(vol) {
        state.volume = Math.max(0, Math.min(1, vol));
        state.isMuted = state.volume === 0;

        state.outputs.forEach(output => {
            output.audio.volume = state.volume;
        });

        const volPercent = Math.round(state.volume * 100);
        
        // Update both UI controls
        els.volumeSlider.value = volPercent;
        els.volumeValue.textContent = volPercent + '%';
        
        els.fileVolumeSlider.value = volPercent;
        els.fileVolumeValue.textContent = volPercent + '%';
        
        updateVolumeIcons();
    }

    function toggleMute() {
        if (state.isMuted) {
            setVolume(state._prevVolume || 0.8);
        } else {
            state._prevVolume = state.volume;
            setVolume(0);
        }
    }

    function updateVolumeIcons() {
        els.volumeIcon.classList.toggle('hidden', state.isMuted);
        els.muteIcon.classList.toggle('hidden', !state.isMuted);
        
        els.fileVolumeIcon.classList.toggle('hidden', state.isMuted);
        els.fileMuteIcon.classList.toggle('hidden', !state.isMuted);
    }

    // ─── Visualization ───────────────────────────────────────
    function setupVisualization() {
        if (!state.primaryAudio) return;

        try {
            if (!state.audioContext) {
                state.audioContext = new (window.AudioContext || window.webkitAudioContext)();
            }

            // Web Audio API gets tricky when reusing elements or switching modes
            // If we already have a source node for this element, reuse it, otherwise create one
            if (!state.primaryAudio._sourceNode) {
                let source;
                if (state.mode === 'capture') {
                    // For capture mode, we create from the stream directly to avoid issues
                    source = state.audioContext.createMediaStreamSource(state.captureStream);
                } else {
                    source = state.audioContext.createMediaElementSource(state.primaryAudio);
                    state.primaryAudio._sourceNode = source;
                }
                
                if (!state.analyser) {
                    state.analyser = state.audioContext.createAnalyser();
                    state.analyser.fftSize = 256;
                    state.analyser.smoothingTimeConstant = 0.8;
                }

                source.connect(state.analyser);
                
                // Only connect to destination in file mode. In capture mode, the output audio elements handle playback.
                // Actually, in both modes, the HTMLAudioElements handle the physical playback via setSinkId.
                // Connecting to destination here would play out of the default device, duplicating audio.
                // BUT MediaElementSource consumes the audio. 
                // However, we want to route audio to multiple sinks.
                // Best approach for multi-sink: Don't connect analyser to destination.
                // The HTMLAudioElements will play on their sinks. 
                // WAIT: If we use createMediaElementSource, it MUTES the HTMLAudioElement unless routed to destination.
                // But we route to multiple sinks via the HTMLAudioElements.
                // To fix this cleanly without breaking setSinkId on the element itself:
                // We actually don't want to use createMediaElementSource on the primaryAudio if it's playing to a specific sink, 
                // because we can't easily route WebAudio nodes to specific sinks in all browsers yet (though setSinkId on AudioContext exists, we are using multiple sinks).
                
                // Let's use a workaround: The primary element plays audio. We capture it, but we MUST route it to destination if it's a MediaElementSource.
                // To avoid issues, let's connect to destination, but only if it's file mode.
                if (state.mode === 'file') {
                    state.analyser.connect(state.audioContext.destination);
                }
            }
        } catch (err) {
            console.warn('Visualization setup failed:', err);
        }
    }

    function startVisualization() {
        if (!state.analyser) return;

        const canvas = state.mode === 'capture' ? els.visualizer : els.fileVisualizer;
        const ctx = canvas.getContext('2d');
        const bufferLength = state.analyser.frequencyBinCount;
        const dataArray = new Uint8Array(bufferLength);

        const dpr = window.devicePixelRatio || 1;
        const rect = canvas.parentElement.getBoundingClientRect();
        canvas.width = rect.width * dpr;
        canvas.height = 120 * dpr;
        canvas.style.width = rect.width + 'px';
        canvas.style.height = '120px';
        ctx.scale(dpr, dpr);

        const WIDTH = rect.width;
        const HEIGHT = 120;

        function draw() {
            state.animationFrame = requestAnimationFrame(draw);

            state.analyser.getByteFrequencyData(dataArray);

            ctx.clearRect(0, 0, WIDTH, HEIGHT);

            const barCount = 64;
            const gap = 2;
            const barWidth = (WIDTH - (barCount - 1) * gap) / barCount;
            const step = Math.floor(bufferLength / barCount);

            for (let i = 0; i < barCount; i++) {
                const value = dataArray[i * step];
                const percent = value / 255;
                const barHeight = Math.max(2, percent * (HEIGHT - 8));

                const x = i * (barWidth + gap);
                const y = HEIGHT - barHeight;

                const hue = 160 + (i / barCount) * 40; 
                const lightness = 45 + percent * 20;
                const alpha = 0.5 + percent * 0.5;

                ctx.fillStyle = `hsla(${hue}, 70%, ${lightness}%, ${alpha})`;
                ctx.beginPath();
                ctx.roundRect(x, y, barWidth, barHeight, 2);
                ctx.fill();

                if (percent > 0.5) {
                    ctx.shadowColor = `hsla(${hue}, 80%, 50%, 0.3)`;
                    ctx.shadowBlur = 8;
                    ctx.fill();
                    ctx.shadowBlur = 0;
                }
            }
        }

        draw();
    }

    function stopVisualization() {
        if (state.animationFrame) {
            cancelAnimationFrame(state.animationFrame);
            state.animationFrame = null;
        }
        
        [els.visualizer, els.fileVisualizer].forEach(canvas => {
            const ctx = canvas.getContext('2d');
            const dpr = window.devicePixelRatio || 1;
            ctx.clearRect(0, 0, canvas.width, canvas.height);
        });
    }

    // ─── Devices ─────────────────────────────────────────────
    function setupDeviceControls() {
        els.btnGrantPermission.addEventListener('click', requestDevicePermission);
        els.btnRefreshDevices.addEventListener('click', refreshDevices);
        
        els.btHelpToggle.addEventListener('click', () => {
            els.btHelpToggle.classList.toggle('open');
            els.btHelpBody.classList.toggle('hidden');
        });

        tryAutoDetectDevices();
    }

    async function tryAutoDetectDevices() {
        try {
            const devices = await navigator.mediaDevices.enumerateDevices();
            const outputs = devices.filter(d => d.kind === 'audiooutput');
            if (outputs.length > 0 && outputs[0].label) {
                populateDevices(outputs);
            }
        } catch (err) {
            console.log('Auto-detect not available');
        }
    }

    async function requestDevicePermission() {
        try {
            const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
            stream.getTracks().forEach(t => t.stop());
            await refreshDevices();
        } catch (err) {
            console.error('Permission denied:', err);
            els.btnGrantPermission.textContent = 'Permission Denied — Try Again';
            els.btnGrantPermission.style.background = 'rgba(239, 71, 111, 0.2)';
            els.btnGrantPermission.style.color = '#ef476f';
            setTimeout(() => {
                els.btnGrantPermission.textContent = 'Enable Audio Devices';
                els.btnGrantPermission.style.background = '';
                els.btnGrantPermission.style.color = '';
            }, 3000);
        }
    }

    async function refreshDevices() {
        els.btnRefreshDevices.classList.add('spinning');
        try {
            const devices = await navigator.mediaDevices.enumerateDevices();
            const outputs = devices.filter(d => d.kind === 'audiooutput');
            populateDevices(outputs);
        } catch (err) {
            console.error('Could not enumerate devices:', err);
        }
        setTimeout(() => els.btnRefreshDevices.classList.remove('spinning'), 600);
    }

    function populateDevices(outputs) {
        const previousEnabled = {};
        state.devices.forEach(d => {
            previousEnabled[d.deviceId] = d.enabled;
        });

        state.devices = outputs.map((device, index) => ({
            deviceId: device.deviceId,
            label: device.label || `Output Device ${index + 1}`,
            groupId: device.groupId,
            enabled: previousEnabled[device.deviceId] !== undefined
                ? previousEnabled[device.deviceId]
                : device.deviceId === 'default',
        }));

        renderDeviceList();

        els.permissionPrompt.classList.add('hidden');
        els.deviceList.classList.remove('hidden');
        els.syncStatus.classList.remove('hidden');
        els.btHelpToggle.parentElement.classList.remove('hidden');

        // Rebuild if active
        if ((state.mode === 'capture' && state.captureStream) || (state.mode === 'file' && state.audioUrl)) {
            const wasPlaying = state.isPlaying;
            rebuildOutputs();
            if (wasPlaying) playAll();
        }

        updateSyncStatus();
        navigator.mediaDevices.ondevicechange = refreshDevices;
    }

    function renderDeviceList() {
        els.deviceList.innerHTML = '';

        state.devices.forEach((device) => {
            const card = document.createElement('div');
            card.className = `device-card${device.enabled ? ' active' : ''}`;
            card.dataset.deviceId = device.deviceId;

            const labelLower = device.label.toLowerCase();
            const isDefault = device.deviceId === 'default';
            const isBluetooth = labelLower.includes('bluetooth') || labelLower.includes('bt') || 
                                labelLower.includes('airpods') || labelLower.includes('buds');
            const isHeadphones = labelLower.includes('headphone') || labelLower.includes('earphone');
            const isHDMI = labelLower.includes('hdmi') || labelLower.includes('display');

            let deviceTypeLabel = 'Audio Output';
            let iconSVG = '';

            if (isBluetooth) {
                deviceTypeLabel = 'Bluetooth';
                iconSVG = `<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M17.71 7.71L12 2h-1v7.59L6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 11 14.41V22h1l5.71-5.71-4.3-4.29 4.3-4.29zM13 5.83l1.88 1.88L13 9.59V5.83zm1.88 10.46L13 18.17v-3.76l1.88 1.88z"/></svg>`;
            } else if (isHeadphones) {
                deviceTypeLabel = 'Headphones';
                iconSVG = `<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M12 1c-4.97 0-9 4.03-9 9v7c0 1.66 1.34 3 3 3h3v-8H5v-2c0-3.87 3.13-7 7-7s7 3.13 7 7v2h-4v8h3c1.66 0 3-1.34 3-3v-7c0-4.97-4.03-9-9-9z"/></svg>`;
            } else if (isHDMI) {
                deviceTypeLabel = 'HDMI / Display';
                iconSVG = `<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M21 3H3c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h5v2h8v-2h5c1.1 0 1.99-.9 1.99-2L23 5c0-1.1-.9-2-2-2zm0 14H3V5h18v12z"/></svg>`;
            } else if (isDefault) {
                deviceTypeLabel = 'System Default';
                iconSVG = `<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M3 9v6h4l5 5V4L7 9H3zm13.5 3c0-1.77-1.02-3.29-2.5-4.03v8.05c1.48-.73 2.5-2.25 2.5-4.02zM14 3.23v2.06c2.89.86 5 3.54 5 6.71s-2.11 5.85-5 6.71v2.06c4.01-.91 7-4.49 7-8.77s-2.99-7.86-7-8.77z"/></svg>`;
            } else {
                iconSVG = `<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M3 9v6h4l5 5V4L7 9H3zm13.5 3c0-1.77-1.02-3.29-2.5-4.03v8.05c1.48-.73 2.5-2.25 2.5-4.02z"/></svg>`;
            }

            card.innerHTML = `
                <div class="device-icon">${iconSVG}</div>
                <div class="device-details">
                    <div class="device-name">${escapeHtml(device.label)}</div>
                    <div class="device-type">${deviceTypeLabel}</div>
                </div>
                <div class="device-toggle"></div>
            `;

            card.addEventListener('click', () => toggleDevice(device.deviceId));
            els.deviceList.appendChild(card);
        });
    }

    function toggleDevice(deviceId) {
        const device = state.devices.find(d => d.deviceId === deviceId);
        if (!device) return;

        device.enabled = !device.enabled;
        
        const card = els.deviceList.querySelector(`[data-device-id="${deviceId}"]`);
        if (card) card.classList.toggle('active', device.enabled);

        const isActive = (state.mode === 'capture' && state.captureStream) || 
                         (state.mode === 'file' && state.audioUrl);

        if (isActive) {
            const wasPlaying = state.isPlaying;
            let currentTime = 0;
            if (state.mode === 'file' && state.primaryAudio) {
                currentTime = state.primaryAudio.currentTime;
            }

            if (device.enabled) {
                const audio = createAudioElement(deviceId);
                if (state.mode === 'file') audio.currentTime = currentTime;
                state.outputs.set(deviceId, { audio, enabled: true });

                if (!state.primaryAudio) {
                    state.primaryAudio = audio;
                    setupVisualization();
                }

                if (wasPlaying) {
                    audio.play().catch(err => console.warn('Play failed:', err));
                }
            } else {
                const output = state.outputs.get(deviceId);
                if (output) {
                    output.audio.pause();
                    output.audio.src = '';
                    output.audio.srcObject = null;
                    state.outputs.delete(deviceId);

                    if (state.primaryAudio === output.audio) {
                        const firstOutput = state.outputs.values().next().value;
                        if (firstOutput) {
                            state.primaryAudio = firstOutput.audio;
                            setupVisualization();
                        } else {
                            state.primaryAudio = null;
                        }
                    }
                }

                if (state.outputs.size === 0) {
                    const audio = createAudioElement('default');
                    if (state.mode === 'file') audio.currentTime = currentTime;
                    state.outputs.set('default', { audio, enabled: true });
                    state.primaryAudio = audio;
                    setupVisualization();
                    if (wasPlaying) {
                        audio.play().catch(err => console.warn('Play failed:', err));
                    }
                }
            }
        }

        updateSyncStatus();
    }

    function updateSyncStatus() {
        const activeCount = state.devices.filter(d => d.enabled).length;
        els.activeDeviceCount.textContent = activeCount || (state.outputs.size > 0 ? state.outputs.size : 0);
    }

    // ─── Utils ───────────────────────────────────────────────
    function formatTime(seconds) {
        if (!seconds || isNaN(seconds)) return '0:00';
        const mins = Math.floor(seconds / 60);
        const secs = Math.floor(seconds % 60);
        return `${mins}:${secs.toString().padStart(2, '0')}`;
    }

    function formatFileSize(bytes) {
        if (bytes < 1024) return bytes + ' B';
        if (bytes < 1048576) return (bytes / 1024).toFixed(1) + ' KB';
        return (bytes / 1048576).toFixed(1) + ' MB';
    }

    function escapeHtml(text) {
        const div = document.createElement('div');
        div.textContent = text;
        return div.innerHTML;
    }

    // ─── Start ───────────────────────────────────────────────
    document.addEventListener('DOMContentLoaded', init);

})();
