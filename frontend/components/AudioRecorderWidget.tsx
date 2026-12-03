"use client";

import React, { useEffect, useRef, useState } from "react";
import { Mic, RotateCcw, Square } from "lucide-react";
import { encodePcmToWavBlob, formatDuration } from "@/lib/api";

interface AudioRecorderWidgetProps {
  onRecorded: (blob: Blob, filename: string, durationSec: number) => void;
  actionLabel?: string;
}

export function AudioRecorderWidget({
  onRecorded,
}: AudioRecorderWidgetProps) {
  const [isRecording, setIsRecording] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [recordedUrl, setRecordedUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const chunksRef = useRef<Float32Array[]>([]);
  const sampleRateRef = useRef<number>(44100);
  const timerRef = useRef<number | null>(null);
  const rafRef = useRef<number | null>(null);
  const startTimeRef = useRef<number>(0);

  const cleanup = () => {
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (rafRef.current) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (processorRef.current) {
      processorRef.current.disconnect();
      processorRef.current = null;
    }
    if (analyserRef.current) {
      analyserRef.current.disconnect();
      analyserRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      cleanup();
      if (recordedUrl) URL.revokeObjectURL(recordedUrl);
    };
  }, [recordedUrl]);

  const drawVisualizer = () => {
    const canvas = canvasRef.current;
    const analyser = analyserRef.current;
    if (!canvas || !analyser) return;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const bufferLength = analyser.frequencyBinCount;
    const dataArray = new Uint8Array(bufferLength);

    const render = () => {
      if (!analyserRef.current) return;
      analyser.getByteTimeDomainData(dataArray);

      ctx.fillStyle = "#071426";
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      ctx.lineWidth = 2;
      ctx.strokeStyle = "#00D4FF";
      ctx.beginPath();

      const sliceWidth = canvas.width / bufferLength;
      let x = 0;
      for (let i = 0; i < bufferLength; i++) {
        const v = dataArray[i] / 128.0;
        const y = (v * canvas.height) / 2;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
        x += sliceWidth;
      }
      ctx.lineTo(canvas.width, canvas.height / 2);
      ctx.stroke();

      rafRef.current = window.requestAnimationFrame(render);
    };

    render();
  };

  const startRecording = async () => {
    setError(null);
    if (recordedUrl) {
      URL.revokeObjectURL(recordedUrl);
      setRecordedUrl(null);
    }

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setError("Microphone API is unavailable in this browser context.");
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;

      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      const audioCtx = new AudioCtx();
      audioCtxRef.current = audioCtx;
      sampleRateRef.current = audioCtx.sampleRate;

      const source = audioCtx.createMediaStreamSource(stream);
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 1024;
      analyserRef.current = analyser;

      const processor = audioCtx.createScriptProcessor(4096, 1, 1);
      processorRef.current = processor;
      chunksRef.current = [];

      processor.onaudioprocess = (event) => {
        const input = event.inputBuffer.getChannelData(0);
        chunksRef.current.push(new Float32Array(input));
      };

      source.connect(analyser);
      analyser.connect(processor);
      processor.connect(audioCtx.destination);

      startTimeRef.current = Date.now();
      setElapsedSec(0);
      setIsRecording(true);

      timerRef.current = window.setInterval(() => {
        setElapsedSec((Date.now() - startTimeRef.current) / 1000);
      }, 100);

      drawVisualizer();
    } catch (err) {
      cleanup();
      setError(
        err instanceof Error
          ? err.message
          : "Microphone access was denied or unavailable."
      );
    }
  };

  const stopRecording = () => {
    const durationSec = (Date.now() - startTimeRef.current) / 1000;
    const totalLen = chunksRef.current.reduce((acc, c) => acc + c.length, 0);
    const merged = new Float32Array(totalLen);
    let offset = 0;
    for (const chunk of chunksRef.current) {
      merged.set(chunk, offset);
      offset += chunk.length;
    }

    const sr = sampleRateRef.current;
    cleanup();
    setIsRecording(false);
    setElapsedSec(durationSec);

    if (merged.length === 0) {
      setError("No audio samples were captured.");
      return;
    }

    const wavBlob = encodePcmToWavBlob(merged, sr);
    const url = URL.createObjectURL(wavBlob);
    setRecordedUrl(url);

    const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
    const filename = `mic_capture_${stamp}.wav`;
    onRecorded(wavBlob, filename, durationSec);
  };

  const resetRecording = () => {
    if (recordedUrl) {
      URL.revokeObjectURL(recordedUrl);
      setRecordedUrl(null);
    }
    setElapsedSec(0);
    setError(null);
  };

  return (
    <div className="space-y-3">
      <div className="rounded-lg border border-[#1E3A5F] bg-[#071426] p-3">
        <canvas
          ref={canvasRef}
          width={500}
          height={84}
          className="w-full h-20 rounded bg-[#071426]"
        />
        <div className="mt-2 flex items-center justify-between text-xs text-[#94A3B8]">
          <span className="flex items-center gap-2">
            <span
              className={`w-2 h-2 rounded-full ${
                isRecording ? "bg-[#EF4444] animate-pulse" : "bg-slate-600"
              }`}
            />
            {isRecording
              ? "Recording live microphone input..."
              : recordedUrl
              ? "Capture ready for playback & action"
              : "Microphone idle"}
          </span>
          <span className="font-mono text-[#00D4FF]">
            {formatDuration(elapsedSec)}
          </span>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2.5">
        {!isRecording ? (
          <button
            type="button"
            onClick={startRecording}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#2563EB] hover:bg-blue-500 text-white text-sm font-medium transition-colors"
          >
            <Mic className="w-4 h-4" />
            Start Recording
          </button>
        ) : (
          <button
            type="button"
            onClick={stopRecording}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#EF4444] hover:bg-red-600 text-white text-sm font-medium transition-colors"
          >
            <Square className="w-4 h-4 fill-current" />
            Stop Recording
          </button>
        )}

        {recordedUrl && !isRecording && (
          <button
            type="button"
            onClick={resetRecording}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#1E3A5F] text-sm text-[#94A3B8] hover:text-[#F1F5F9] hover:bg-[#0B1D33] transition-colors"
          >
            <RotateCcw className="w-4 h-4" />
            Clear
          </button>
        )}
      </div>

      {recordedUrl && !isRecording && (
        <div className="pt-1">
          <audio src={recordedUrl} controls className="w-full h-10" />
        </div>
      )}

      {error && (
        <p className="text-xs text-[#EF4444] bg-[#EF4444]/10 border border-[#EF4444]/30 rounded-lg px-3 py-2">
          {error}
        </p>
      )}
    </div>
  );
}
