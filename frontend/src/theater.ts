export type TheaterSettings = { name: string; accent: string; footer: string; contacts: string };

export function buttonText(color: string) {
  const channels = color.slice(1).match(/../g);
  if (!channels) return '#fff';
  const linear = channels.map(hex => {
    const channel = parseInt(hex, 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  const luminance = 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
  const whiteContrast = 1.05 / (luminance + 0.05);
  const blackContrast = (luminance + 0.05) / 0.05;
  return whiteContrast >= blackContrast ? '#fff' : '#000';
}
