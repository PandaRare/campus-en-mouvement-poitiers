import { useState } from "react";
import { supabase } from "../lib/supabase";

// Même règle que le trigger SQL enforce_univ_email (le serveur reste l'arbitre final) :
// @univ-poitiers.fr, @etu.univ-poitiers.fr et tout autre sous-domaine de univ-poitiers.fr
const UNIV_EMAIL = /^[^@\s]+@([a-z0-9-]+\.)*univ-poitiers\.fr$/i;
const UNIV_ERROR =
  "L’inscription est réservée aux adresses de l’Université de Poitiers (@univ-poitiers.fr, @etu.univ-poitiers.fr).";

export default function Auth() {
  const [mode, setMode] = useState("login"); // 'login' | 'signup' | 'forgot'
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(null); // { type, text }

  const isSignup = mode === "signup";
  const isForgot = mode === "forgot";

  async function handleSubmit(e) {
    e.preventDefault();
    setMessage(null);

    if (isSignup && !UNIV_EMAIL.test(email.trim())) {
      setMessage({ type: "error", text: UNIV_ERROR });
      return;
    }

    setBusy(true);

    if (isForgot) {
      // Même message que l'adresse existe ou non : on ne révèle pas quels comptes existent
      const { error: resetError } = await supabase.auth.resetPasswordForEmail(
        email.trim(),
        {
          redirectTo: `${window.location.origin}/`,
        },
      );
      setMessage(
        resetError
          ? { type: "error", text: resetError.message }
          : {
              type: "ok",
              text: "Si un compte existe avec cette adresse, un lien de réinitialisation vient d’être envoyé. Pensez à vérifier vos courriers indésirables.",
            },
      );
      setBusy(false);
      return;
    }

    const { error } = isSignup
      ? await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: {
            emailRedirectTo: `${window.location.origin}/`,
          },
        })
      : await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        });

    if (error) {
      // Le trigger SQL refuse les autres domaines ; Supabase ne remonte alors qu'une erreur générique
      const refused = /database error saving new user/i.test(error.message);
      setMessage({ type: "error", text: refused ? UNIV_ERROR : error.message });
    } else if (isSignup) {
      setMessage({
        type: "ok",
        text: "Compte créé. Confirmez votre adresse via le lien reçu par e-mail.",
      });
    }
    // En connexion réussie, App.jsx bascule automatiquement via onAuthStateChange.
    setBusy(false);
  }

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center px-6 py-10">
      <div className="mb-8">
        <img
          src="/logo.png"
          alt="Campus en Mouvement"
          width={720}
          height={720}
          className="mx-auto mb-4 h-48 w-48"
        />
        <h1 className="text-center text-2xl leading-tight font-semibold">
          Le campus se déplace ensemble.
        </h1>
        <p className="text-pine-700 mt-3 text-center text-sm">
          Proposez vos places libres, trouvez un trajet, partagez les frais.
        </p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
        <label className="block">
          <span className="text-pine-700 text-sm">Adresse e-mail</span>
          <input
            type="email"
            required
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="prenom.nom@etu.univ-poitiers.fr"
            className="border-pine-100 focus:border-pine-500 mt-1 w-full rounded-xl border bg-white px-4 py-3 text-base outline-none"
          />
        </label>

        {!isForgot && (
          <label className="block">
            <span className="text-pine-700 text-sm">Mot de passe</span>
            <input
              type="password"
              required
              minLength={8}
              autoComplete={isSignup ? "new-password" : "current-password"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="8 caractères minimum"
              className="border-pine-100 focus:border-pine-500 mt-1 w-full rounded-xl border bg-white px-4 py-3 text-base outline-none"
            />
          </label>
        )}

        {message && (
          <p
            className={`rounded-xl px-4 py-3 text-sm ${
              message.type === "error"
                ? "bg-red-50 text-red-800"
                : "bg-pine-100 text-pine-900"
            }`}
          >
            {message.text}
          </p>
        )}

        <button
          type="submit"
          disabled={busy}
          className="bg-pine-900 w-full rounded-xl py-3.5 font-medium text-white disabled:opacity-50"
        >
          {busy
            ? "Un instant…"
            : isForgot
              ? "Envoyer le lien"
              : isSignup
                ? "Créer mon compte"
                : "Me connecter"}
        </button>
      </form>

      <div className="mt-6 flex flex-col items-start gap-3">
        <button
          type="button"
          onClick={() => {
            setMode(mode === "login" ? "signup" : "login");
            setMessage(null);
          }}
          className="text-pine-700 text-sm underline underline-offset-4"
        >
          {mode === "login"
            ? "Créer un compte étudiant"
            : "J’ai déjà un compte"}
        </button>
        {mode === "login" && (
          <button
            type="button"
            onClick={() => {
              setMode("forgot");
              setMessage(null);
            }}
            className="text-pine-700 text-sm underline underline-offset-4"
          >
            Mot de passe oublié ?
          </button>
        )}
      </div>
    </main>
  );
}
