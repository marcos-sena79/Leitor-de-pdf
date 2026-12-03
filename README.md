# 📖 Leitor de PDF

Um leitor de livros em PDF com cara de **Kindle**, que roda no navegador do celular ou do computador. Ele também ajuda a criar o **hábito de ler todos os dias** e pode **ler o livro em voz alta** para você.

## O que ele faz

### Leitura estilo Kindle
- **Biblioteca** com capas, porcentagem lida e o último livro aberto primeiro.
- **Toque na lateral direita** (ou deslize, ou use a seta →) para avançar e **na esquerda** para voltar. **Toque no centro** para mostrar os menus.
- Reabre o livro **exatamente onde você parou**.
- Dois modos de leitura:
  - **Página original**: mostra o PDF como ele é (ajuste à página ou à largura).
  - **Texto ajustável**: extrai o texto e o redistribui como num e-book, com tamanho de fonte, tipo de fonte, espaçamento e margens ajustáveis.
- Temas **Claro**, **Sépia** e **Escuro**, inclusive no modo página original.
- **Sumário** do PDF, **ir para a página**, **marcadores** (com a "orelha" no canto da página) e **busca** no livro inteiro, que ignora acentos.

### 🔥 Meta diária e lembretes
- Defina quantos minutos quer ler por dia (5 a 90 min).
- O app conta o tempo lido, tanto lendo quanto ouvindo, e mostra o progresso de hoje, os últimos 7 dias e a **sequência de dias seguidos**.
- **Lembrete** no horário que você escolher, se ainda não tiver lido:
  *"Faltam 4h para o dia acabar. Não esqueça de ler seu livro hoje! Faltam 9 min para a sua meta. Não perca sua sequência de 4 dias 🔥"*
  Se a meta ainda não tiver sido batida, há um segundo aviso às 23h.
- Botões para criar um **lembrete diário na agenda** (Google Agenda ou arquivo `.ics` para iPhone/Outlook). Esse lembrete avisa mesmo com o app fechado.

> ⚠️ **Limitação dos navegadores:** um site só consegue mostrar notificações enquanto está aberto, mesmo que em segundo plano. Para o aviso chegar **com o app totalmente fechado**, use o lembrete na agenda. A alternativa seria transformar o projeto num app nativo, conforme descrito em "Próximos passos".

### 🎧 Leitura em voz alta
- Toque no ícone de **fone de ouvido**: o app lê o livro frase por frase, **destaca a frase sendo lida** (no modo texto) e passa as páginas sozinho.
- Você escolhe a **voz** e a **velocidade** (0,75× a 2×). Há também **frase anterior/próxima** e um **timer** que para a leitura sozinho, útil para ouvir antes de dormir.
- Mostra **controles na tela de bloqueio** e aceita o botão de play/pause do fone.
- O app escolhe sozinho a voz **mais natural** disponível em português; ela aparece marcada com ★ na lista.

**Para ter uma voz mais humana:**
| Aparelho | O que fazer |
|---|---|
| **Computador** | Use o navegador **Microsoft Edge**, que traz vozes neurais gratuitas ("Francisca", "Antonio", "Thalita" *Online (Natural)*). |
| **iPhone** | Ajustes → Acessibilidade → Conteúdo Falado → Vozes → Português (Brasil) → baixe a voz **"Luciana (Aprimorada/Premium)"**. |
| **Android** | Configurações → Acessibilidade → Saída de conversão de texto em voz → use o **Mecanismo de fala do Google** e baixe a voz em português de alta qualidade. |

> ⚠️ **Tela bloqueada:** no Android com Chrome a leitura costuma continuar com a tela apagada, mas isso depende do aparelho. **No iPhone, o Safari pausa a voz ao bloquear a tela.** Para garantir a leitura com o celular bloqueado e com voz ainda mais humana, veja "Próximos passos".

## Como usar

O leitor precisa ser aberto por um endereço `http://` ou `https://`; abrir o `index.html` direto com dois cliques não funciona.

**No computador:**
```bash
cd Leitor-de-pdf
python3 -m http.server 8000
```
Depois abra **http://localhost:8000** no navegador.

**No celular:** publique a pasta no **GitHub Pages** (Settings → Pages → *Deploy from branch*) ou em qualquer hospedagem estática. Abra o endereço no celular e use **"Adicionar à tela inicial"** para ele virar um app. O app também funciona offline.

Os livros ficam salvos **só no seu aparelho**, no armazenamento do navegador. Nada é enviado para a internet.

### Atalhos de teclado
| Tecla | Ação |
|---|---|
| → / Espaço / PageDown | Próxima página |
| ← / PageUp | Página anterior |
| B | Marcar ou desmarcar a página |
| F | Buscar |
| L | Ouvir (voz alta) |
| Esc | Fechar menus / voltar à biblioteca |

## Estrutura

```
index.html            Interface
css/style.css         Visual e temas
js/app.js             Biblioteca, leitor, painéis, integração geral
js/text.js            Extrai parágrafos do PDF (modo texto e voz)
js/tts.js             Leitura em voz alta
js/habit.js           Meta diária, sequência e lembretes
js/db.js              Armazenamento local dos livros (IndexedDB)
sw.js                 Funcionamento offline e clique na notificação
vendor/pdfjs/         PDF.js 4.10 (Mozilla, licença Apache 2.0)
```

## Próximos passos possíveis
- **Voz de IA ultra-realista** (ex.: ElevenLabs, OpenAI, Azure Neural): soa como uma pessoa de verdade e toca como áudio normal, ou seja, **continua com a tela bloqueada também no iPhone**. Exige uma chave de API e tem custo por uso.
- **App nativo (Android/iOS) com Capacitor**: o mesmo código vira um app de loja, com **notificações agendadas que chegam com o app fechado** e áudio em segundo plano garantido.
- Destaques e anotações no texto, dicionário e estatísticas de leitura.
