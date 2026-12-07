# Orlevet

Plataforma multiempresa de gestão veterinária e pet shop. Esta entrega cobre a fundação e os primeiros fluxos operacionais. O projeto pode ser executado no Work com dados persistentes e uma base separada de demonstração.

## Executar

Requer Node.js 24. O projeto usa os módulos HTTP, criptográficos e SQLite do Node, sem dependências npm externas.

```bash
mkdir -p data
npm run provision -- admin@example.test "Administrador" data/convite.txt
ENABLE_DEMO=1 npm start
```

Abra `http://localhost:3000`. Use o link individual de `data/convite.txt` para definir a senha. A demonstração fica em `/demo` e usa outro banco. Os convites do ambiente privado expiram em 48 horas e têm uso único. Compartilhe cada convite apenas com o destinatário.

```bash
npm test
```

Os testes levantam um servidor temporário e usam bancos isolados em memória. A prévia privada do Work tem configuração própria de origem HTTPS. `/healthz` verifica conectividade com o banco e disponibilidade da aplicação.

- [Guia de uso](docs/uso.md)
- [Arquitetura e operação](docs/arquitetura.md)
- [Implantação no Render](docs/render.md)
- [Situação das fases e dependências](docs/entrega.md)
- [Identidade visual e consulta do nome](docs/marca.md)

## Áudio do Tico

A voz do personagem foi sintetizada localmente em português brasileiro com Chatterbox Multilingual, usando a fala de um cachorro de animação como referência de timbre. O site distribui as falas geradas e os efeitos sonoros licenciados. [Modelo Chatterbox Multilingual](https://huggingface.co/onnx-community/chatterbox-multilingual-ONNX)

Os efeitos sonoros usam trechos editados de gravações sob licença CC0.

- Latidos gravados por yunjish. [Pomeranian Small Dog Barking](https://freesound.org/people/yunjish/sounds/608732/)
- Ofegadas gravadas por qubodup. [Dog Panting Loop](https://freesound.org/people/qubodup/sounds/827433/)
