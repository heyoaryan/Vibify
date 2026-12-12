import { LITE } from '../lite';

/**
 * A heavily blurred copy of a (tiny, 50px) artwork used as a backdrop.
 *
 * Normal: CSS blur on the full-size element. Lite: the blur runs on a 48px
 * element that is then scaled up with a transform — it looks the same but the
 * GPU only blurs a 48×48 texture instead of the whole screen on every frame.
 */
export function BlurBg({ src, className = '', zoom = 1.4 }: { src: string; className?: string; zoom?: number }) {
  if (!LITE) {
    return <img src={src} alt="" aria-hidden className={`absolute inset-0 h-full w-full object-cover blur-3xl ${className}`} />;
  }
  const scale = (Math.max(window.innerWidth, window.innerHeight) * zoom) / 48;
  return (
    <div aria-hidden className={`pointer-events-none absolute inset-0 overflow-hidden ${className}`}>
      <img
        src={src}
        alt=""
        decoding="async"
        style={{
          position: 'absolute', left: '50%', top: '50%', width: 48, height: 48, objectFit: 'cover',
          transform: `translate(-50%, -50%) scale(${scale})`, filter: 'blur(2.5px)', willChange: 'transform',
        }}
      />
    </div>
  );
}
