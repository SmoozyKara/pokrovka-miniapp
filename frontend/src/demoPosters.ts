import stageA from './media/demo-stage-a.webp';
import stageB from './media/demo-stage-b.webp';

type Scene = { sheet: 'a' | 'b'; x: number; y: number };
const scenes: Record<string, Scene> = {
  'light-in-the-window': { sheet: 'a', x: 0, y: 0 },
  'last-tram': { sheet: 'a', x: 50, y: 0 },
  'paper-sea': { sheet: 'a', x: 100, y: 0 },
  'guest-for-tea': { sheet: 'a', x: 0, y: 100 },
  'clockmakers-morning': { sheet: 'a', x: 50, y: 100 },
  'mirror-room': { sheet: 'a', x: 100, y: 100 },
  'silent-map': { sheet: 'b', x: 0, y: 0 },
  'april-in-a-suitcase': { sheet: 'b', x: 100, y: 0 },
  'bird-on-the-roof': { sheet: 'b', x: 0, y: 100 },
  'between-lines': { sheet: 'b', x: 100, y: 100 },
};

export function demoPoster(slug: string) {
  const scene = Object.hasOwn(scenes, slug) ? scenes[slug] : undefined;
  if (!scene) return;
  return {
    sheet: scene.sheet,
    style: {
      backgroundImage: `url("${scene.sheet === 'a' ? stageA : stageB}")`,
      backgroundPosition: `${scene.x}% ${scene.y}%`,
    },
  };
}
