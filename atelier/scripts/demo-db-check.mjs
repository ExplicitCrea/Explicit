// Ouvre puis referme la base de démo. Code de sortie 0 : lisible. Lancé dans un
// processus à part par scripts/demo.mjs, pour qu'un plantage de PGlite ne
// garde aucun fichier ouvert.
import {PGlite} from '@electric-sql/pglite';
try{
  const db=new PGlite(process.argv[2]);
  await db.waitReady;
  await db.query('SELECT 1');
  await db.close();
  process.exit(0);
}catch{process.exit(1);}
