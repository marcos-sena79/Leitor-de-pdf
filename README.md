# 📖 Leitor de PDF

Um leitor de livros em PDF com cara de **Kindle**. Funciona como **app de celular** (Android e iPhone) e também no navegador. Ele ajuda a criar o **hábito de ler todos os dias** e pode **ler o livro em voz alta** para você, inclusive com o celular bloqueado.

**👉 Usar agora no navegador: https://marcos-sena79.github.io/Leitor-de-pdf/**
No iPhone, abra no Safari e toque em Compartilhar → **Adicionar à Tela de Início**.

## 📱 Instalar no celular (Android)

1. Baixe o arquivo **`leitor-de-pdf.apk`**: na aba **Actions** do GitHub → *App Android (APK)* → última execução → *Artifacts*.
2. Abra o arquivo no celular. Se aparecer um aviso, permita **"Instalar apps desconhecidos"** para o navegador ou o gerenciador de arquivos.
3. Abra o app, toque em **Adicionar PDF** e escolha seus livros.

> O APK é gerado automaticamente pelo GitHub Actions a cada envio de código (`.github/workflows/android-apk.yml`).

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

> **No app de celular**, os lembretes ficam agendados no sistema e **chegam mesmo com o app fechado**. Se você bater a meta antes, o aviso do dia é cancelado. No Android 12+, permita "Alarmes e lembretes" (o app mostra o botão) para o aviso chegar no minuto exato.
>
> **No navegador**, os avisos só aparecem com o leitor aberto. Por isso existem os botões de lembrete na agenda.

### 🎧 Leitura em voz alta
- Toque no ícone de **fone de ouvido**: o app lê o livro frase por frase, **destaca a frase sendo lida** (no modo texto) e passa as páginas sozinho.
- Você escolhe a **voz** e a **velocidade** (0,75× a 2×). Há também **frase anterior/próxima** e um **timer** que para a leitura sozinho, útil para ouvir antes de dormir.
- Mostra **controles na tela de bloqueio** e aceita o botão de play/pause do fone.
- O app escolhe sozinho a voz **mais natural** disponível em português; ela aparece marcada com ★ na lista.

### ✨ Vozes de IA (Google e ElevenLabs)
Para uma voz **realmente humana**, toque em **✨ Vozes de IA** no player, cole a chave de API do serviço e toque em **Salvar e testar**. O app toca uma amostra e passa a usar a voz de IA. Depois é só alternar no seletor do player entre *Voz do aparelho*, *IA · Google* e *IA · ElevenLabs*, inclusive no meio da leitura.

| Serviço | Qualidade | Custo (preços de dez/2026, confira no site) | 1 hora de leitura ≈ 60 mil caracteres |
|---|---|---|---|
| **Google Chirp 3 HD** | Muito natural | 1 milhão de caracteres **grátis por mês**; depois, US$ 30 por milhão | ≈ 16 h/mês grátis; depois ≈ US$ 1,80/h |
| **ElevenLabs** | A mais humana e expressiva | Grátis: 10 mil/mês; Starter US$ 6/mês ≈ 75 mil; avulso ≈ US$ 0,08 por mil | ≈ US$ 5/h (Flash v2.5: metade) |

- **A chave fica só no seu aparelho.** Ela nunca vai para o código, que é público.
- **Trechos já ouvidos ficam guardados** no aparelho. Pausar, voltar ou reouvir não gasta créditos de novo (o app guarda até ~1.500 frases).
- O app mostra quanto você usou no mês, contado neste aparelho.
- A voz de IA toca como **áudio de verdade**, então tende a continuar com a tela bloqueada, **inclusive no Safari do iPhone** (o que a voz do aparelho não faz).
- Precisa de internet para gerar frases novas. As 6 próximas frases são baixadas com antecedência.

**Chave do Google:**
1. Em [console.cloud.google.com](https://console.cloud.google.com/), crie um projeto e ative o **faturamento** (pede cartão, mesmo para usar só o grátis).
2. Ative a API **[Cloud Text-to-Speech](https://console.cloud.google.com/apis/library/texttospeech.googleapis.com)**.
3. **APIs e serviços → Credenciais → Criar credenciais → Chave de API**.
4. Edite a chave: em **Restrições de API**, deixe só "Cloud Text-to-Speech API". Assim, mesmo que alguém veja a chave, ela não serve para outras coisas.
5. Recomendado: em **Faturamento → Orçamentos e alertas**, crie um alerta (ex.: US$ 5).

**Chave da ElevenLabs:**
1. Crie a conta em [elevenlabs.io](https://elevenlabs.io/).
2. Abra [Configurações → API Keys](https://elevenlabs.io/app/settings/api-keys) → **Create API key** com as permissões **Text to Speech** e **Voices (leitura)**. Se quiser, defina um limite de créditos para a chave.
3. Para vozes com sotaque brasileiro: na [Voice Library](https://elevenlabs.io/app/voice-library), filtre por *Portuguese* e adicione as que gostar. Elas aparecem primeiro no app (marcadas com ★).
4. No app, escolha o modelo: **Multilingual v2** (a mais natural para livros), **v3** (mais expressiva) ou **Flash v2.5** (metade do preço).

**Voz do aparelho (grátis):**
| Aparelho | O que fazer |
|---|---|
| **Computador** | Use o navegador **Microsoft Edge**, que traz vozes neurais gratuitas ("Francisca", "Antonio", "Thalita" *Online (Natural)*). |
| **iPhone** | Ajustes → Acessibilidade → Conteúdo Falado → Vozes → Português (Brasil) → baixe a voz **"Luciana (Aprimorada/Premium)"**. |
| **Android** | Configurações → Acessibilidade → Saída de conversão de texto em voz → use o **Mecanismo de fala do Google** e baixe a voz em português de alta qualidade. |

> **Tela bloqueada:** no **app**, a leitura continua com o celular bloqueado. No Android aparece a notificação "Lendo agora" com os botões ⏮ ⏯ ⏭ ✕, que também funcionam na tela de bloqueio e no fone. O app entrega várias frases e páginas adiantadas ao motor de voz do celular, para não parar quando o sistema "adormece" o app.
>
> No **navegador**, o Android costuma continuar lendo com a tela apagada (depende do aparelho), mas o Safari do iPhone pausa a voz.

## Usar no navegador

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

## Compilar o app

Requisitos: Node.js 22+. Para Android: JDK 21 e Android SDK, ou o Android Studio. Para iPhone: um Mac com Xcode.

```bash
npm install
npm run apk        # gera android/app/build/outputs/apk/debug/app-debug.apk
npm run android    # abre o projeto no Android Studio
npm run ios        # abre o projeto no Xcode (Mac)
```

`npm run build` copia o app web para `www/`, que é a pasta empacotada no app. `npx cap sync` atualiza os projetos nativos.

**iPhone:** no Xcode, selecione seu iPhone, vá em *Signing & Capabilities* e escolha seu Apple ID (*Team*). Depois clique em ▶. Com um Apple ID gratuito o app funciona por 7 dias e precisa ser reinstalado. Com a conta de desenvolvedor Apple (US$ 99/ano) ele dura 1 ano e pode ir para a App Store/TestFlight.

## Estrutura

```
index.html            Interface
css/style.css         Visual e temas
js/app.js             Biblioteca, leitor, painéis, integração geral
js/text.js            Extrai parágrafos do PDF (modo texto e voz)
js/tts.js             Leitura em voz alta
js/habit.js           Meta diária, sequência e lembretes
js/db.js              Armazenamento local dos livros (IndexedDB)
js/native.js          Recursos do app: lembretes agendados, voz nativa, botão voltar
js/cloud-tts.js       Vozes de IA (Google Chirp 3 HD e ElevenLabs), cache de áudio
sw.js                 Funcionamento offline e clique na notificação
vendor/pdfjs/         PDF.js 4.10 (Mozilla, licença Apache 2.0)
scripts/build-web.mjs Copia o app web para www/ (pasta do app)
capacitor.config.json Configuração do app (Capacitor 8)
android/              Projeto Android
  .../ReaderPlaybackService.java  Leitura em voz alta com a tela bloqueada
  .../ReaderServicePlugin.java    Ponte entre esse serviço e o JavaScript
ios/                  Projeto iOS (Xcode)
```

## Próximos passos possíveis
- **Baixar o livro inteiro em áudio** com a voz de IA, para ouvir offline (num avião, por exemplo).
- **Publicar na Play Store / App Store**: exige gerar uma versão assinada (release) e ter uma conta de desenvolvedor.
- **"Abrir com" Leitor de PDF**: abrir PDFs direto do gerenciador de arquivos ou do WhatsApp.
- Destaques e anotações no texto, dicionário e estatísticas de leitura.
