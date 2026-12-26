import bcrypt from 'bcryptjs';
import { config } from '../config.js';
import { User } from '../db/models/User.js';
import { Match } from '../db/models/Match.js';

export const DEMO_TEAMS = {
  home: {
    code: 'IND',
    name: 'India',
    players: [
      'R. Sharma',
      'Y. Jaiswal',
      'V. Kohli',
      'S. Yadav',
      'R. Pant',
      'H. Pandya',
      'R. Jadeja',
      'A. Patel',
      'K. Yadav',
      'J. Bumrah',
      'A. Singh',
    ],
  },
  away: {
    code: 'AUS',
    name: 'Australia',
    players: [
      'T. Head',
      'M. Marsh',
      'G. Maxwell',
      'M. Stoinis',
      'T. David',
      'J. Inglis',
      'P. Cummins',
      'M. Starc',
      'A. Zampa',
      'J. Hazlewood',
      'N. Ellis',
    ],
  },
};

export async function seedDatabase() {
  // Seed admin account if not present
  const existingAdmin = await User.findOne({ email: config.adminEmail.toLowerCase() });
  if (!existingAdmin) {
    const passwordHash = await bcrypt.hash(config.adminPassword, 10);
    await User.create({
      email: config.adminEmail.toLowerCase(),
      passwordHash,
      name: config.adminName,
      role: 'admin',
    });
  }

  // Seed a demo fan account for easy manual testing
  const demoFanEmail = 'fan@krikbuzz.live';
  const existingFan = await User.findOne({ email: demoFanEmail });
  if (!existingFan) {
    const passwordHash = await bcrypt.hash('FanPass123!', 10);
    await User.create({
      email: demoFanEmail,
      passwordHash,
      name: 'Aarav',
      role: 'fan',
    });
  }

  // Seed the always-live demo match with id "demo"
  const existingMatch = await Match.findOne({ id: 'demo' });
  if (!existingMatch) {
    await Match.create({
      id: 'demo',
      title: 'IND vs AUS',
      format: `T${config.demoOversPerInnings} Blitz`,
      venue: 'Wankhede Stadium, Mumbai',
      status: 'live',
      oversPerInnings: config.demoOversPerInnings,
      cycle: 1,
      lastSeq: 0,
      tossWinner: 'IND',
      tossDecision: 'bat',
      teams: DEMO_TEAMS,
      currentInnings: 1,
      battingTeamCode: 'IND',
      bowlingTeamCode: 'AUS',
      target: null,
      inningsSummaries: [],
      resultText: '',
    });
  }
}
