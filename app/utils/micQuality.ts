// dB relative to full scale. These are input-level estimates, not speech recognition.
export function assessMic(room: number[], speech: number[], clipped: number) {
  const percentile = (values: number[], fraction: number) => {
    const sorted = [...values].sort((a, b) => a - b)
    return sorted[Math.floor((sorted.length - 1) * fraction)] ?? -100
  }
  const background = percentile(room, 0.5)
  const voice = percentile(speech, 0.9)
  const contrast = voice - background
  const variation = voice - percentile(speech, 0.1)
  const result = (grade: 'Good' | 'Average' | 'Poor' | 'Checking', hint: string) =>
    ({ grade, hint, background, voice, contrast, variation, clipped })
  if (room.length < 5 || speech.length < 8)
    return result('Checking', 'Speak at your usual volume for a few seconds.')
  if (clipped >= 2 || voice > -6)
    return result('Poor', 'The input is too loud and may distort. Turn down the gain or move back.')
  if (voice < -60)
    return result('Poor', 'No usable sound. Check for mute or choose another microphone.')
  if (voice < -40)
    return result('Poor', 'The input is too quiet. Move closer or increase the microphone gain.')
  if (contrast < 8)
    return result('Poor', 'Little change from room sound. Reduce background noise and retry with a quiet start.')
  if (voice > -12 || clipped)
    return result('Average', 'Loud peaks may distort. Lower the microphone gain slightly.')
  if (voice < -30)
    return result('Average', 'Your voice is a little quiet. Move closer to the microphone.')
  if (contrast < 18 || background > -35)
    return result('Average', 'Background sound may compete with your voice. Move closer or reduce the noise.')
  // A steady tone or a fan can be loud and well above the baseline.
  if (variation < 6)
    return result('Average', 'The sound is unusually steady. Check for music or hum and try a spoken sentence.')
  return result('Good', 'The signal stands out from the room sound. This check can’t verify speech clarity.')
}
