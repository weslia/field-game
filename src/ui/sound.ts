let audioContext: AudioContext | null = null

/** 必須在使用者點擊時呼叫一次，手機瀏覽器才允許之後播放音效 */
export function unlockAudio() {
  audioContext ??= new AudioContext()
  void audioContext.resume()
}

const SOUNDS = {
  arrive: [523, 659, 784, 1047],
  warning: [330, 247, 330, 247],
  notice: [784, 1047],
}

export function playSound(name: keyof typeof SOUNDS) {
  // iOS Safari 不支援震動，只能靠畫面和音效
  navigator.vibrate?.(name === 'warning' ? [300, 150, 300] : [150, 80, 150])

  if (!audioContext) return
  const start = audioContext.currentTime

  SOUNDS[name].forEach((frequency, index) => {
    const oscillator = audioContext!.createOscillator()
    const gain = audioContext!.createGain()
    const at = start + index * 0.16

    oscillator.type = 'triangle'
    oscillator.frequency.value = frequency
    gain.gain.setValueAtTime(0.25, at)
    gain.gain.exponentialRampToValueAtTime(0.001, at + 0.15)
    oscillator.connect(gain).connect(audioContext!.destination)
    oscillator.start(at)
    oscillator.stop(at + 0.16)
  })
}
