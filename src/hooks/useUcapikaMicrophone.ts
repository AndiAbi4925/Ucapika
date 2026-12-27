import { useEffect, useState } from "react";

export function useUcapikaMicrophone(deviceId: string) {
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [testing, setTesting] = useState(false);
  const [level, setLevel] = useState(0);
  const [error, setError] = useState("");

  useEffect(() => {
    const media = navigator.mediaDevices;
    if (!media) return;
    let active = true;
    const refresh = async () => {
      const next = await media.enumerateDevices().catch(() => []);
      if (active) setDevices(next.filter((device) => device.kind === "audioinput"));
    };
    void refresh();
    media.addEventListener("devicechange", refresh);
    return () => {
      active = false;
      media.removeEventListener("devicechange", refresh);
    };
  }, [testing]);

  useEffect(() => {
    if (!testing) return;
    let stopped = false;
    let timer = 0;
    let stream: MediaStream | undefined;
    let context: AudioContext | undefined;
    setLevel(0);
    setError("");

    async function measureInput() {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: deviceId ? { deviceId: { exact: deviceId } } : true,
        });
        if (stopped) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        stream.getAudioTracks()[0]?.addEventListener("ended", () => {
          if (stopped) return;
          setTesting(false);
          setError("The microphone disconnected. Choose another input and try again.");
        }, { once: true });
        context = new AudioContext();
        const analyser = context.createAnalyser();
        context.createMediaStreamSource(stream).connect(analyser);
        const data = new Float32Array(analyser.fftSize);
        const update = () => {
          analyser.getFloatTimeDomainData(data);
          const rms = Math.sqrt(data.reduce((sum, value) => sum + value * value, 0) / data.length);
          setLevel(Math.min(1, rms * 6));
          timer = window.setTimeout(update, 80);
        };
        update();
      } catch {
        if (!stopped) {
          setError("Check microphone access and your selected input, then try again.");
          setTesting(false);
        }
      }
    }
    void measureInput();
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      stream?.getTracks().forEach((track) => track.stop());
      void context?.close();
    };
  }, [deviceId, testing]);

  return { devices, testing, setTesting, level: testing ? level : 0, error };
}
