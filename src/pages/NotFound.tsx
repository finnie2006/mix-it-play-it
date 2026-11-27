import { Link } from "react-router";

const NotFound = () => (
  <div className="min-h-screen flex items-center justify-center bg-linear-to-br from-slate-950 via-slate-900 to-slate-950">
    <div className="text-center">
      <h1 className="text-4xl font-bold text-white mb-4">404</h1>
      <p className="text-lg text-slate-400 mb-6">Page not found</p>
      {/* Link (not <a href="/">) so navigation stays inside the HashRouter under file:// in Electron */}
      <Link to="/" className="text-sky-400 hover:text-sky-300 underline underline-offset-4">
        Return to dashboard
      </Link>
    </div>
  </div>
);

export default NotFound;
