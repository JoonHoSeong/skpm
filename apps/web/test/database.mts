import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";

export function database(t) {
  const sql=new DatabaseSync(":memory:");
  t.after(()=>sql.close());
  const migrate=(name:string)=>sql.exec(readFileSync(new URL("../migrations/"+name+".sql",import.meta.url),"utf8"));
  sql.exec("pragma foreign_keys=on");
  migrate("0001_init");
  for(const name of ["joonhoseong","tester","second"])sql.prepare("INSERT INTO users VALUES (?,?,?)").run(name,"unused",name==="joonhoseong"?"2026-12-18T02:17:11.932Z":"2026");
  migrate("0002_catalog");
  migrate("0003_followup");
  migrate("0004_catalog_pipeline");
  migrate("0005_catalog_stats");
  migrate("0006_security_reporting");
  const db={
    prepare(query) {
      const stmt=sql.prepare(query);
      let args=[];
      return {bind(...params){args=params;return this}, first:async()=>stmt.get(...args)??null, all:async()=>({results:stmt.all(...args)}),run:()=>stmt.run(...args)};
    },
    async batch(stmts) {
      sql.exec("BEGIN");
      try{const results=stmts.map(s=>s.run());sql.exec("COMMIT");return results}
      catch(err){sql.exec("ROLLBACK");throw err}
    },
  };
  return {db,sql};
}
