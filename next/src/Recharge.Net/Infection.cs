using System;
using System.Collections.Generic;
using System.Linq;

namespace Recharge.Net
{
    /// <summary>
    /// Infection, a Tag variant: patient zero starts infected; an infected player who touches a survivor infects them, and
    /// infected players stay infected. The round ends when one survivor is left (the last survivor wins) or when the
    /// timer runs out (every survivor shares the win). If the last survivors are infected at the same moment, nobody
    /// survives and the ones infected last share first place.
    /// Places: survivors first; then the infected in reverse order of infection (the longer you lasted, the better);
    /// patient zero last. Every client applies the same infections, so the places agree.
    /// </summary>
    public sealed class InfectionRules
    {
        private readonly HashSet<int> _players;
        private readonly List<List<int>> _waves = new List<List<int>>(); // infections in order; one wave per moment
        private readonly HashSet<int> _infected = new HashSet<int>();

        public int PatientZero { get; }
        public bool Over { get; private set; }
        public bool TimedOut { get; private set; }

        public InfectionRules(IEnumerable<int> players, int patientZero)
        {
            _players = new HashSet<int>(players) { patientZero };
            PatientZero = patientZero;
            _infected.Add(patientZero);
            _waves.Add(new List<int> { patientZero });
            CheckOver();
        }

        public bool IsInfected(int id) => _infected.Contains(id);
        public bool Plays(int id) => _players.Contains(id);
        public IEnumerable<int> Survivors => _players.Where(p => !_infected.Contains(p));
        public int SurvivorCount => _players.Count(p => !_infected.Contains(p));
        public int PlayerCount => _players.Count;

        /// <summary>The sole survivor once the round is over that way, else -1.</summary>
        public int LastSurvivor => Over && SurvivorCount == 1 ? Survivors.First() : -1;

        /// <summary>An infection reported by <paramref name="by"/>; ignored unless the infector is infected and the target isn't.</summary>
        public bool Infect(int target, int by) => InfectMany(new[] { target }, by);

        /// <summary>Several players caught at the same moment (they share a place if it comes to that).</summary>
        public bool InfectMany(IEnumerable<int> targets, int by)
        {
            if (Over || !_infected.Contains(by)) return false;
            var wave = targets.Where(t => _players.Contains(t) && !_infected.Contains(t)).Distinct().ToList();
            if (wave.Count == 0) return false;
            foreach (var t in wave) _infected.Add(t);
            _waves.Add(wave);
            CheckOver();
            return true;
        }

        /// <summary>A player left: they drop out of the round (and can't win).</summary>
        public void Leave(int id)
        {
            if (id == PatientZero || !_players.Remove(id)) return;
            _infected.Remove(id);
            foreach (var w in _waves) w.Remove(id);
            _waves.RemoveAll(w => w.Count == 0);
            CheckOver();
        }

        public void TimeUp()
        {
            if (Over) return;
            TimedOut = true;
            Over = true;
        }

        private void CheckOver()
        {
            if (_players.Count >= 2 && SurvivorCount <= 1) Over = true;
        }

        public Dictionary<int, int> Placements()
        {
            var places = new Dictionary<int, int>();
            int place = 1;
            var survivors = Survivors.OrderBy(id => id).ToList();
            foreach (var id in survivors) places[id] = place;
            if (survivors.Count > 0) place += survivors.Count;
            for (int w = _waves.Count - 1; w >= 0; w--)
            {
                foreach (var id in _waves[w]) places[id] = place;
                place += _waves[w].Count;
            }
            return places;
        }
    }
}
