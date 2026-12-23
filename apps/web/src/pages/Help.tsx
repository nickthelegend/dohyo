/** Help: the questions people ask first, each answered in a line or two. */
import { useNavigate } from "react-router-dom";
import { CAST } from "../art";
import { startTour } from "../components/Tour";
import { Bar } from "../components/shell";

const ASKED: [string, string][] = [
  ["How do I win?", "Pick a coin and say up or down. Your wrestler pushes while your call beats theirs. Whoever is ahead at the final bell takes the pot."],
  ["What do the sumo words mean?", "The dohyo is the ring. A stable is a squad, the banzuke is the ranking, and the tournament is the week's season."],
  ["Is it real money?", "No. Test XLM is free and worth nothing."],
  ["Who decides?", "A contract on Stellar, with prices from the Reflector oracle. Nobody here can change a result."],
  ["What if nobody answers?", "Your stake comes back to you."],
  ["Where is my account?", "Your passkey is the key to it, on your phone or in your password manager. There is no seed phrase."],
  [`Who are ${CAST.rival}, ${CAST.seats[0]} and ${CAST.seats[1]}?`, "House bots. They play with their own test XLM and always say Bot."],
  ["Who can read my chats?", "A squad's channels are for its members. Messages between two people are for those two, but our server can read them."],
  ["What is a key?", "A squad's vault has three keys, and any two of them move its XLM. That is on chain. Friends only talk."],
];

export default function Help() {
  const nav = useNavigate();
  return (
    <div className="screen settings">
      <Bar back="/settings" title="Help" />
      <div className="col">
        <div className="help">
          {ASKED.map(([q, a]) => (
            <details key={q} className="fold">
              <summary>{q}</summary>
              <p>{a}</p>
            </details>
          ))}
        </div>
        <button className="btn lg" onClick={() => startTour(nav)}>
          Show me around
        </button>
      </div>
    </div>
  );
}
