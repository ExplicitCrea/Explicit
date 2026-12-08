// Mode démo local : Atelier tourne sans Clerk, sans Neon et sans Blob, avec une
// base PGlite jetable et un utilisateur fictif. Il sert à travailler sur
// l'interface en direct. Triple verrou : variable explicite, serveur de
// développement, et jamais sur un déploiement Vercel (VERCEL_ENV y est défini).
export const localDemo=process.env.ATELIER_LOCAL_DEMO==='1'&&process.env.NODE_ENV==='development'&&!process.env.VERCEL_ENV;

export const demoIdentity={subject:'local-demo',email:'demo@atelier.local',fullName:'Louis (démo locale)'};

