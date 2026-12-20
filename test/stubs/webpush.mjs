import fs from "node:fs";
export default {
  generateVAPIDKeys: () => ({ publicKey: "BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U", privateKey: "x" }),
  setVapidDetails() {},
  async sendNotification(sub, payload) { fs.appendFileSync("/tmp/nok-pushes.log", payload + "\n"); },
};
