# Escritório de Agentes — resumo para pedir um visual novo

Este arquivo está aqui para você **colar no Claude** (ou em qualquer ajudante) quando quiser pedir uma aparência nova.
Ele explica, sem termo técnico, o que o programa é, o que ele faz e o que não pode mudar.

## O que é o escritório
É um programa que roda no seu computador e mostra um **escritório desenhado**: salas, móveis e pessoas em pixel art.
Tem **15 funcionários fixos**, cada um com nome, cargo, sala e um prompt próprio (Arthur o CEO, Camila de Produto, Lucas de Telas, Mateus do Servidor, Beatriz de Testes, Helena de Revisão, Rafael de Segurança e Custos, Júlia de Textos, Fernanda de Marketing, Gabriela de Design, Pedro de Pesquisa, Ana de Relatórios, Gustavo de Operações, Diego de Arquitetura e Bruno de Requisitos).
Cada pedido que você manda vira uma pessoa trabalhando na sala da pasta do projeto, ligada ao **OpenCode**.
Enquanto a pessoa trabalha, você vê a pessoa agindo; se ela precisar de você, levanta a mão; quando termina, entrega o resultado.
Não é uma imagem parada nem um jogo: é uma tela viva, ligada ao OpenCode.

## O que dá para fazer hoje
- **Abrir com um clique:** dois cliques em `LIGAR.cmd` ligam o OpenCode, o escritório e o navegador (sem copiar senha).
- **Mandar para o time:** botão de envelope na barra de cima; escolhe o funcionário (por cargo), a pasta do projeto e escreve o pedido. Cada funcionário usa o prompt do seu cargo no OpenCode, só acorda quando chamado e há limite de 40 tarefas por dia.
- **Ver o time:** quem está trabalhando, em qual sala e o que está fazendo.
- **Meu dia:** botão na barra de cima; mostra quanto tempo foi trabalhado, quanto tempo esperou você, por projeto e por hora.
- **Personalizar:** botão direito na sala muda o nome; botão direito na pessoa muda nome, rosto e roupa.
- **Acompanhar de fora:** pelo celular na mesma rede dá para olhar (sem mexer, por segurança).

## Onde fica a aparência
O visual **não é uma foto pronta: é desenhado por código**. Dá para mudar cores, móveis, pessoas e até o estilo inteiro, mexendo nos arquivos certos:

| O que muda | Arquivos |
| --- | --- |
| Nome na aba, ícone da aba e cores do navegador | `client/index.html`, `client/public/manifest.webmanifest` |
| Cores, botões, janelas e texto dos painéis | `client/src/ui/styles.css` |
| Marca "AGENTES" em pixel e ícones da barra | `client/src/ui/icons.ts` |
| Cores e clima do mundo (tema) | `client/src/art/theme.ts` |
| Piso, paredes, móveis e salas desenhados | `client/src/art/` e `client/src/world/` |
| Rosto, cabelo e roupa das pessoas | `client/src/art/character/render.ts`, `appearance.ts`, `hair.ts` |
| Botões de cima e janela "Mandar para o time" | `client/src/ui/topbar.ts`, `client/src/ui/tarefa.ts` |
| Janela "Meu dia" | `client/src/ui/daystats.ts`, `client/src/ui/daystats-launcher.ts` |

Tudo em `server/` é o funcionamento interno (ligar o programa, ler o OpenCode, guardar o histórico).
`shared/equipe.ts` e `opencode.json` são o cadastro dos funcionários (nomes, cargos, salas e prompts).
**Para mudar só a aparência, não mexa em `server/`, `shared/equipe.ts` nem `opencode.json`.**

## Regras que não podem ser quebradas
1. **O único lugar de onde vêm os agentes é o OpenCode.** Nunca colocar Claude Code, Codex, Grok ou outro executor como fonte.
2. **Zero custo extra.** Sem API paga, sem compra, sem imagem gerada paga, sem Docker.
3. **Sem precisar de administrador** no Windows (o Node é portátil).
4. **Textos da tela em português do Brasil**, simples.
5. Os botões que já existem (**Mandar para o time**, **Meu dia**, renomear) continuam funcionando.
6. A cada mudança o GitHub faz duas conferências automáticas (`CI` e `OpenCode-only check`): testes, build e checagem de que só o OpenCode está ligado. As duas têm que ficar verdes.

## Como está hoje (para referência)
- Nome: **Escritório de Agentes**
- Marca: **AGENTES** em pixel art
- Cores: azul-noite (`#0c141e`) + verde-água (`#4ee0c1`), com modo claro
- Pessoas: 15 funcionários fixos em 6 departamentos (Diretoria, Planejamento, Engenharia, Qualidade, Conteúdo e Visual, Pesquisa e Operações); nomes brasileiros; cada sala leva o nome da pasta do projeto

## Pedido pronto para colar no Claude

> Quero mudar só a **aparência** do meu "Escritório de Agentes": um programa de escritório virtual em pixel art com 15 funcionários de cargos fixos, que mostra as conversas do OpenCode como pessoas em salas por projeto.
> O visual é desenhado por código: painéis e cores em `client/src/ui/styles.css`, marca e ícones em `client/src/ui/icons.ts`, título em `client/index.html` e `client/public/manifest.webmanifest`, tema em `client/src/art/theme.ts`, mundo e móveis em `client/src/art/` e `client/src/world/`, personagens em `client/src/art/character/`.
> **[ESCREVA AQUI COMO VOCÊ QUER QUE FIQUE]** — por exemplo: "quero um escritório claro, com plantas, mesa de madeira, luz de manhã e pessoas de uniforme azul", ou "quero trocar a pixel art por um visual mais limpo e moderno", ou "quero salas com nomes de departamentos (CEO, Programação, Marketing)".
> Regras: não mexer em `server/`, `shared/equipe.ts` nem `opencode.json`; não adicionar Claude, Codex nem outro agente como fonte (só OpenCode); zero custo extra, sem Docker nem API paga; textos em português do Brasil; manter funcionando "Mandar para o time", "Meu dia" e renomear; não quebrar `npm run typecheck`, `npm test` nem `npm run build`.
> Me devolva os arquivos **completos**, um por um, com o caminho de cada um, prontos para substituir.

## Depois que o Claude devolver os arquivos
1. No GitHub do projeto (`https://github.com/EngDev-Victor/escritorio-agentes`), abra cada arquivo indicado, clique no lápis, cole o conteúdo novo e clique em **Commit changes**.
2. Espere `CI` e `OpenCode-only check` ficarem verdes (ver em **Actions**).
3. No computador, atualize a pasta do projeto (`git pull`) e dê dois cliques em `LIGAR.cmd`.
