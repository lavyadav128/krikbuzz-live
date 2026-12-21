export const DEMO_TEAMS = {
  teamA: {
    code: 'MUM',
    name: 'Mumbai Mavericks',
    shortName: 'MUM',
    color: '#0EA5E9',
    players: [
      { id: 'mum-1', name: 'Rohit Nair', role: 'bat', battingStyle: 'RHB' },
      { id: 'mum-2', name: 'Ishan Kulkarni', role: 'wk', battingStyle: 'LHB' },
      { id: 'mum-3', name: 'Surya Menon', role: 'bat', battingStyle: 'RHB' },
      { id: 'mum-4', name: 'Tilak Verma', role: 'bat', battingStyle: 'LHB' },
      { id: 'mum-5', name: 'Hardik Deshmukh', role: 'all', battingStyle: 'RHB', bowlingStyle: 'RMF' },
      { id: 'mum-6', name: 'Nehal Joshi', role: 'bat', battingStyle: 'LHB' },
      { id: 'mum-7', name: 'Krunal Patil', role: 'all', battingStyle: 'LHB', bowlingStyle: 'SLA' },
      { id: 'mum-8', name: 'Jasprit Gill', role: 'bowl', battingStyle: 'RHB', bowlingStyle: 'RF' },
      { id: 'mum-9', name: 'Akash Rao', role: 'bowl', battingStyle: 'RHB', bowlingStyle: 'RFM' },
      { id: 'mum-10', name: 'Piyush Iyer', role: 'bowl', battingStyle: 'LHB', bowlingStyle: 'LB' },
      { id: 'mum-11', name: 'Arjun Shetty', role: 'bowl', battingStyle: 'LHB', bowlingStyle: 'LMF' },
    ],
  },
  teamB: {
    code: 'BLR',
    name: 'Bengaluru Blazers',
    shortName: 'BLR',
    color: '#EF4444',
    players: [
      { id: 'blr-1', name: 'Virat Kapoor', role: 'bat', battingStyle: 'RHB' },
      { id: 'blr-2', name: 'Devansh Padikkal', role: 'bat', battingStyle: 'LHB' },
      { id: 'blr-3', name: 'Rajat Chauhan', role: 'bat', battingStyle: 'RHB' },
      { id: 'blr-4', name: 'Dinesh Karthik', role: 'wk', battingStyle: 'RHB' },
      { id: 'blr-5', name: 'Shivam Reddy', role: 'all', battingStyle: 'LHB', bowlingStyle: 'RM' },
      { id: 'blr-6', name: 'Riyan Sen', role: 'all', battingStyle: 'RHB', bowlingStyle: 'OB' },
      { id: 'blr-7', name: 'Washington Roy', role: 'all', battingStyle: 'LHB', bowlingStyle: 'OB' },
      { id: 'blr-8', name: 'Mohammed Siraj', role: 'bowl', battingStyle: 'RHB', bowlingStyle: 'RF' },
      { id: 'blr-9', name: 'Yash Dayal', role: 'bowl', battingStyle: 'RHB', bowlingStyle: 'LMF' },
      { id: 'blr-10', name: 'Harshal Patel', role: 'bowl', battingStyle: 'RHB', bowlingStyle: 'RMF' },
      { id: 'blr-11', name: 'Yuzvendra Das', role: 'bowl', battingStyle: 'RHB', bowlingStyle: 'LB' },
    ],
  },
};

export function pickBowlerOrder(team) {
  return team.players.filter((p) => p.role === 'bowl' || p.role === 'all').slice(-5);
}
