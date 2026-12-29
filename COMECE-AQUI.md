# Comece aqui — nosso escritório (OpenCode como fonte)

Este é o **nosso** projeto: uma cópia do Habblaud na conta `EngDev-Victor`.
A fonte dos agentes é o **OpenCode** (não Claude, não Codex).

## O que é "modo Node" (sem termo técnico)
Existem dois jeitos de ligar:
- **Caixa pronta (Docker):** não usamos aqui, porque ainda não enxerga o OpenCode.
- **Jeito direto (o nosso):** você abre a pasta do projeto e manda ligar. É esse que usamos.

## Antes de começar (1 vez) — sem precisar de administrador
Se o instalador do Node.js pedir senha de administrador, use o jeito portátil (não instala nada no Windows):
1. Baixe o arquivo **node-v26.15.1-win-x64.zip** em: https://nodejs.org/dist/v26.15.1/node-v26.15.1-win-x64.zip
2. Na pasta do projeto, clique com o botão direito no zip e escolha **Extrair Tudo** (deixe a pasta `node-v26.15.1-win-x64` dentro de `habblaud`).
3. Dê **dois cliques em PREPARAR.cmd** — ele prepara o escritório e o OpenCode sozinho.
4. Depois, toda vez que quiser abrir, dê **dois cliques em LIGAR.cmd** e abra **http://localhost:4747**.

Se você já tem o Node.js instalado e o comando `npm` funciona, pode pular para a seção "Ligando (toda vez)" abaixo.

## Antes de começar (1 vez)
1. Tenha o **Node.js 22.12 ou mais novo** instalado (nodejs.org).
2. Tenha o **OpenCode** instalado (`opencode.ai`).
3. Baixe esta pasta:
   ```powershell
   git clone https://github.com/EngDev-Victor/habblaud.git
   cd habblaud
   npm install
   ```

## Ligando (toda vez)
Abra **dois terminais** na pasta `habblaud`:

**Terminal 1 — liga o OpenCode para o escritório enxergar:**
```powershell
opencode serve --port 4096
```

**Terminal 2 — liga o escritório (só OpenCode):**
```powershell
npm run start:opencode
```

Depois abra no navegador: **http://localhost:4747**

Quando você usar o OpenCode normalmente (abrir uma sessão com o `opencode`), a pessoa aparece no escritório na sala da pasta do projeto. Para testar rapidinho, no terminal 1 você pode deixar o `opencode serve` rodando e abrir outra sessão do OpenCode em qualquer pasta.

## Conferindo se ligou
Acesse **http://localhost:4747/api/health** — deve mostrar `opencode` na lista de fontes, com `ok: true`.

## Depois (quando fizermos a nossa versão)
Esta pasta é sua: dá para mudar cores, personagens, nome e o visual inteiro, e no final transformar em um programa do Windows com ícone próprio. O crédito original do Habblaud fica no `LICENSE` (MIT).

## Se a tela estiver vazia
- Confira se o Terminal 1 (`opencode serve --port 4096`) continua aberto.
- Confira se o Terminal 2 mostra "Fonte: OpenCode em http://127.0.0.1:4096".
- Abra uma sessao normal do OpenCode: a pessoa aparece e senta na sala.
