import { useState } from "react";
import { supabase } from "../lib/supabase";

// Affichée après un clic sur le lien « mot de passe oublié » (événement PASSWORD_RECOVERY).
export default function ResetPassword({ onDone }) {
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(null);

  async function handleSubmit(e) {
    e.preventDefault();
    setMessage(null);
    if (password !== confirm) {
      setMessage("Les deux mots de passe ne sont pas identiques.");
      return;
    }
    setBusy(true);
    const { error } = await supabase.auth.updateUser({ password });
    setBusy(false);
    if (error) {
      setMessage(error.message);
      return;
    }
    onDone();
  }

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center px-6 py-10">
      <h1 className="mb-2 text-center text-2xl font-semibold">
        Nouveau mot de passe
      </h1>
      <p className="text-pine-700 mb-6 text-center text-sm">
        Choisissez un nouveau mot de passe pour votre compte.
      </p>
      <form onSubmit={handleSubmit} className="space-y-4">
        <label className="block">
          <span className="text-pine-700 text-sm">Nouveau mot de passe</span>
          <input
            type="password"
            required
            minLength={8}
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="8 caractères minimum"
            className="border-pine-100 focus:border-pine-500 mt-1 w-full rounded-xl border bg-white px-4 py-3 text-base outline-none"
          />
        </label>
        <label className="block">
          <span className="text-pine-700 text-sm">
            Confirmer le mot de passe
          </span>
          <input
            type="password"
            required
            minLength={8}
            autoComplete="new-password"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            className="border-pine-100 focus:border-pine-500 mt-1 w-full rounded-xl border bg-white px-4 py-3 text-base outline-none"
          />
        </label>
        {message && (
          <p className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-800">
            {message}
          </p>
        )}
        <button
          type="submit"
          disabled={busy}
          className="bg-pine-900 w-full rounded-xl py-3.5 font-medium text-white disabled:opacity-50"
        >
          {busy ? "Un instant…" : "Enregistrer"}
        </button>
      </form>
    </main>
  );
}
