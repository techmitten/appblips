/** The brand picture behind the tour's introduction, matching the title screen. */
export default function SplashArt() {
  return (
    <div className="splash-lockup">
      <p className="splash-name"><Wordmark /></p>
      <p className="splash-tagline">Ship your ideas.</p>
    </div>
  );
}

/**
 * The AppBlips wordmark, sized by the text around it: a dotless i, so its red
 * dot can move on its own. `children` go behind the dot. Hidden from screen
 * readers, so name it where it is used.
 */
export function Wordmark({ children }) {
  return (
    <span className="splash-wordmark" aria-hidden="true">
      AppBl
      <span className="splash-i">
        ı
        {children}
        <span className="splash-dot" />
      </span>
      ps
    </span>
  );
}
