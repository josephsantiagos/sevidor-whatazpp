require("dotenv").config();
const express = require("express");
const whatsapp = require("./whatsapp.js");
const webhookApp = require("./webhook.js");
const path = require("path");
const bodyParser = require("body-parser");
const sqlite3 = require("sqlite3").verbose();
const { getClient } = require("./whatsapp.js");

const PORT = process.env.PORT || 3000;
const app = express();

app.use(express.json());
app.use(bodyParser.urlencoded({ extended: true }));

// Inicia o cliente WhatsApp
whatsapp.startWhatsApp();

// Monta as rotas do Webhook (Chatwoot → WhatsApp)
app.use("/", webhookApp);

// Conecta ao banco local de contatos
const db = new sqlite3.Database(path.resolve(process.cwd(), "db", "contacts.db"));

// Helper para usar db.all com Promise
function dbAllAsync(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.all(sql, params, (err, rows) => {
      if (err) return reject(err);
      resolve(rows || []);
    });
  });
}

// === Página /mensagens ===
app.get("/mensagens", async (req, res) => {
  const client = getClient();
  if (!client) return res.send("⚠️ Cliente WhatsApp ainda não está inicializado.");

  // Pega conversas do WhatsApp
  let chats = [];
  try {
    chats = await client.getChats();
  } catch (err) {
    console.error("Erro ao buscar conversas:", err?.message || err);
    chats = [];
  }

  // Pega contatos do banco (await)
  let contatosBanco = [];
  try {
    contatosBanco = await dbAllAsync("SELECT * FROM contacts ORDER BY id DESC");
  } catch (err) {
    console.error("Erro ao ler DB:", err?.message || err);
    contatosBanco = [];
  }

  // Monta a lista unificada
  const todos = [];

  contatosBanco.forEach((c) => {
    todos.push({
      origem: "Banco",
      number: c.number,
      name: c.number,
      lastMessage: "-",
    });
  });

  chats.forEach((chat) => {
    // Ignora grupos
    if (chat && chat.id && chat.id.user && !chat.isGroup) {
      const number = `+${String(chat.id.user).replace(/\D/g, "")}`;
      const jaExiste = todos.find((x) => x.number === number);
      if (!jaExiste) {
        todos.push({
          origem: "WhatsApp",
          number,
          name: chat.name || number,
          lastMessage: chat.lastMessage?.body || "(sem mensagens)",
          chatId: chat.id?._serialized || null,
        });
      }
    }
  });

  // Gera as linhas da tabela
  const linhas = todos
    .map(
      (c) => `
      <tr>
        <td style="text-align:center"><input type="checkbox" name="contatos" value="${c.number}" class="checkContato"></td>
        <td>${c.origem}</td>
        <td>${c.name}</td>
        <td>${c.number}</td>
        <td>${c.lastMessage}</td>
      </tr>
    `
    )
    .join("");

  // HTML final
  const html = `
  <!DOCTYPE html>
  <html lang="pt-BR">
  <head>
    <meta charset="UTF-8" />
    <title>Envio em Massa WhatsApp</title>
    <style>
      body { font-family: Arial, sans-serif; background:#f9f9f9; padding:20px; }
      h1 { text-align:center; margin-bottom:20px; }
      .top-bar { max-width:1100px; margin:0 auto 20px; background:white; padding:16px; border-radius:8px; box-shadow:0 1px 6px rgba(0,0,0,0.06); }
      textarea { width:100%; height:80px; padding:8px; border-radius:6px; border:1px solid #ddd; box-sizing:border-box; }
      .actions { margin-top:10px; display:flex; gap:10px; justify-content:center; }
      .btn { background:#25D366; color:white; padding:10px 16px; border:none; border-radius:6px; cursor:pointer; }
      .btn:hover { opacity:0.95; }
      .btn-red { background:#f44336; }
      table { border-collapse: collapse; width:100%; max-width:1100px; margin:20px auto; background:white; border-radius:6px; overflow:hidden; }
      th, td { padding:10px 12px; border-bottom:1px solid #eee; text-align:left; }
      th { background:#25D366; color:white; position:sticky; top:0; }
      thead th { position: sticky; top: 0; z-index: 2; }
      tbody tr:hover { background:#fafafa; }
      @media (max-width:800px) {
        table, thead, tbody, th, td, tr { display:block; }
        thead { display:none; }
        tr { margin-bottom:10px; border:1px solid #eee; border-radius:6px; padding:10px; }
        td { border:none; display:flex; justify-content:space-between; }
      }
    </style>
  </head>
  <body>
    <h1>💬 Envio de Mensagens WhatsApp em Massa</h1>

    <form action="/enviar-multiplo" method="POST" onsubmit="return confirmarEnvio();">
      <div class="top-bar">
        <label><strong>Mensagem a ser enviada:</strong></label><br>
        <textarea name="mensagem" placeholder="Digite sua mensagem..." required></textarea>
        <div class="actions">
          <button type="button" onclick="selecionarTodos(true)" class="btn">Selecionar Todos</button>
          <button type="button" onclick="selecionarTodos(false)" class="btn btn-red">Desmarcar Todos</button>
          <button type="submit" class="btn">📤 Enviar para Selecionados</button>
        </div>
        <div style="text-align:center; margin-top:8px;"><small id="contador">0 contatos selecionados</small></div>
      </div>

      <table>
        <thead>
          <tr>
            <th style="width:48px; text-align:center">✔</th>
            <th>Origem</th>
            <th>Nome</th>
            <th>Número</th>
            <th>Última Mensagem</th>
          </tr>
        </thead>
        <tbody>
          ${linhas}
        </tbody>
      </table>
    </form>

    <script>
      function selecionarTodos(estado) {
        document.querySelectorAll('.checkContato').forEach(chk => chk.checked = estado);
        atualizarContador();
      }

      function confirmarEnvio() {
        const selecionados = document.querySelectorAll('.checkContato:checked').length;
        if (selecionados === 0) {
          alert('Selecione pelo menos um contato.');
          return false;
        }
        return confirm('Enviar mensagem para ' + selecionados + ' contato(s)?');
      }

      function atualizarContador() {
        const n = document.querySelectorAll('.checkContato:checked').length;
        document.getElementById('contador').innerText = n + ' contatos selecionados';
      }

      // atualiza contador quando clicar nas checkboxes (delegation)
      document.addEventListener('change', function(e) {
        if (e.target && e.target.classList && e.target.classList.contains('checkContato')) {
          atualizarContador();
        }
      });

      // inicializa contador
      atualizarContador();
    </script>
  </body>
  </html>
  `;

  res.send(html);
});

// === Envio em massa ===
app.post("/enviar-multiplo", async (req, res) => {
  const { contatos, mensagem } = req.body;
  const client = getClient();
  if (!client) return res.send("⚠️ Cliente WhatsApp não está inicializado.");

  let numeros = [];
  if (!contatos) numeros = [];
  else if (typeof contatos === "string") numeros = [contatos];
  else if (Array.isArray(contatos)) numeros = contatos;

  let enviados = 0;
  for (const numero of numeros) {
    const cleanNumber = String(numero).replace(/\D/g, "");
    const chatId = `${cleanNumber}@c.us`;
    try {
      await client.sendMessage(chatId, mensagem);
      console.log('Mensagem enviada para', numero);
      enviados++;
    } catch (err) {
      console.error('Erro ao enviar para', numero, err?.message || err);
    }
  }

  res.send(`
    <script>
      alert('Mensagens enviadas com sucesso para ${enviados} contato(s)!');
      window.location.href='/mensagens';
    </script>
  `);
});

// === Inicia servidor ===
app.listen(PORT, () => {
  console.log(`🚀 Servidor rodando na porta ${PORT}`);
});
