# Comece aqui — Escritório de Agentes (OpenCode como fonte)

Este é o **nosso** escritório: uma versão própria do Habblaud na conta `EngDev-Victor`.
O único lugar de onde vêm os agentes é o **OpenCode** (não Claude, não Codex). Sem Docker, sem custo extra.

## Abrir (todo dia) — um clique só
1. Dê **dois cliques em `LIGAR.cmd`** na pasta do projeto.
2. Ele liga o OpenCode, lê a senha sozinho, liga o escritório e abre o navegador em **http://localhost:4747**.
   Não precisa copiar senha nem abrir dois terminais.

## Preparar (só na primeira vez, sem administrador)
1. Baixe o Node portátil: https://nodejs.org/dist/v26.15.1/node-v26.15.1-win-x64.zip
2. Extraia o zip na pasta do projeto (a pasta `node-v26.15.1-win-x64` fica dentro dela). O `node-path.cmd` encontra o Node mesmo dentro da pasta dupla.
3. Dê **dois cliques em `PREPARAR.cmd`** — ele instala o escritório e o `@opencode/cli` (versão 2).
4. Depois é só usar o `LIGAR.cmd`.

> Se você já tem Node 22.12+ e `npm` funcionando, pode pular o passo 1–3.

## O que dá para fazer no escritório
- **Mandar para o time:** clique no botão de envelope na barra de cima. Escolha o **funcionário** (15 pessoas em 6 departamentos), a pasta do projeto e escreva o pedido.
  Cada funcionário tem **nome, cargo e prompt próprio** em `opencode.json` e `shared/equipe.ts`: o Arthur coordena, o Lucas cuida de telas, o Mateus do servidor, a Beatriz testa, a Helena revisa, o Rafael confere segredo e custo, e assim por diante.
  A pessoa escolhida entra na sala e começa o pedido no OpenCode.
- **Ver quem está trabalhando:** cada sessão do OpenCode vira uma pessoa na sala da pasta do projeto.
- **Meu dia:** clique em **"Meu dia"** na barra de cima para ver para onde foi o tempo, por projeto e por hora.
- **Trocar nome da sala e da pessoa:** clique com o botão direito na sala ou na pessoa.

## Time (15 funcionários em 6 salas)
| Sala | Funcionários |
| --- | --- |
| Diretoria | Arthur (CEO / Coordenador) |
| Planejamento | Camila (Gerente de Produto), Bruno (Analista de Requisitos) |
| Engenharia | Diego (Arquiteto), Lucas (Programador de Telas), Mateus (Programador do Servidor), Beatriz (Testadora) |
| Qualidade | Helena (Revisora de Código), Rafael (Segurança e Custos) |
| Conteúdo e Visual | Júlia (Redatora), Fernanda (Marketing), Gabriela (Designer de Visual) |
| Pesquisa e Operações | Pedro (Pesquisador), Ana (Relatórios do Dia), Gustavo (Operações) |

Para mudar nome, cargo, sala ou prompt de alguém, edite `shared/equipe.ts` e `opencode.json` (os dois têm o mesmo `id`).
Todos usam o modelo gratuito já configurado no OpenCode, só acordam quando você chama e há limite de **40 tarefas por dia** para não estourar cota.

## Conferindo se ligou
Abra **http://localhost:4747/api/health** — deve mostrar `opencode` na lista de fontes, com `ok: true`, e `docker: false`.

## Se a tela estiver vazia
- Feche a janela do `LIGAR.cmd` e dê dois cliques de novo (ele religa o OpenCode e o escritório juntos).
- Confira se o `api/health` mostra `opencode: ok: true`.
- Nada foi apagado: as conversas continuam no OpenCode e no histórico do escritório.

## Créditos
Visual e código derivados do Habblaud (licença MIT, em `LICENSE`), com nome, marca e cores próprios.
