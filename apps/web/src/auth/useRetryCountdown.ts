import { useEffect, useState } from 'react';

export function useRetryCountdown() {
  const [deadline, setDeadline] = useState(0);
  const [seconds, setSeconds] = useState(0);

  useEffect(() => {
    if (!deadline) return;
    const timer = window.setInterval(() => {
      const remaining = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
      setSeconds(remaining);
      if (!remaining) window.clearInterval(timer);
    }, 250);
    return () => window.clearInterval(timer);
  }, [deadline]);

  function wait(secondsToWait: number) {
    setSeconds(secondsToWait);
    setDeadline(secondsToWait ? Date.now() + secondsToWait * 1000 : 0);
  }

  return { seconds, wait };
}
