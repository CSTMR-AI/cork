# Primeros pasos

Usa **Node.js 24** y [clona la rama publicada](#desde-una-copia-local). Puedes ejecutar el compilador desde esa copia sin instalar paquetes de npm. Primero ejecutarás un programa. Después introducirás dos errores para ver qué comprobación detecta cada uno.

**¿Usas un agente de programación?** [Copia la primera instrucción](prompts.md) para crear una vista previa de una tarjeta de felicitación. Incluye ejemplos que puedes comprobar por tu cuenta.

## Prueba un programa

Puedes ejecutar este ejemplo en el [editor interactivo](../lang/playground/README.md). Cambia el `21` en `main` y vuelve a pulsar **Run**. Observa tanto el resultado como la prueba.

~~~crk
twice : Int -> Int
twice(n) = n * 2

main : () -> Int
main() = twice(21)

test "twice doubles an input" do
  expect twice(21) == 42
end
~~~

La firma indica qué recibe y qué devuelve la función. La ecuación de la línea siguiente explica cómo calcular el resultado. La función `main()` no recibe argumentos y devuelve el valor que ves en la salida. Aunque cambies `main`, la prueba sigue comprobando el mismo caso.

## Desde una copia local

Empieza con la rama publicada del repositorio público, **main** (0.1.0-preview.2). Esta guía también sirve para la versión 0.2.0-preview.3, aún sin publicar. Para probar [las funciones de develop](roadmap.md), usa una copia de esa rama. Cuando compares compilaciones, anota tanto el identificador del commit como la versión.

**Sin comprobar en las pruebas sin conexión de la documentación.** Estos comandos descargan el repositorio de GitHub.

~~~sh
git clone --branch main https://github.com/CSTMR-AI/cork.git
cd cork
git rev-parse HEAD
~~~

Desde ese directorio, ejecuta los siguientes comandos. Si ya existe `hello`, elige otro nombre para el proyecto.

~~~sh
node --version
node lang/cork --version
node lang/cork init hello
node lang/cork check hello
node lang/cork run hello
node lang/cork verify hello --all --fresh
~~~

Deberías ver `v24.x`, la versión del compilador, un proyecto con el archivo `hello/src/Main.crk` y el resultado `42`. El resumen de la verificación incluye la prueba del proyecto inicial y las comprobaciones de la biblioteca. Puedes usar el compilador directamente. Para trabajar en el propio Cork o en el sitio web, instala las herramientas de desarrollo con `npm ci --ignore-scripts`.

### Plataformas probadas

La integración continua (CI) usa Ubuntu (`ubuntu-latest`) con Node.js 24. El paquete declara `node >=24`. La CI no prueba otras versiones de Node ni otras plataformas como macOS y Windows.

## Introduce dos errores

1. Abre `hello/src/Main.crk`. Sustituye `n * 2` por `n * 3`. Ejecuta `node lang/cork check hello`. El resultado sigue siendo un entero, así que la comprobación pasa. Ejecuta `node lang/cork verify hello --all --fresh`. La prueba indica que el resultado difiere del esperado.
2. Sustituye `n * 3` por `"forty-two"`, incluidas las comillas. Vuelve a comprobar el programa. Esta vez el comprobador de tipos rechaza la función antes de ejecutarla.
3. Vuelve a escribir `n * 2`. Ejecuta `node lang/cork build hello`. El compilador escribe el código JavaScript, las declaraciones de tipos y los archivos de ejecución en `hello/generated/`. Para cambiar el resultado, edita el código fuente.

## Usa un ZIP con el código fuente

Si no tienes Git, extrae el código fuente de un ZIP de confianza y abre el directorio que contiene `lang/cork` y `package.json`. Sigue [los pasos para una copia local](#desde-una-copia-local) a partir de `node --version`. Conserva el archivo y los datos de la revisión para poder repetir el proceso.

## Instala Cork en una aplicación

Si ya usas Cork, [revisa los tres cambios incompatibles](migration.md#upgrade-to-020-preview3) antes de sustituir la versión que tienes fijada.

El paquete de npm llamado `cork` pertenece a otro proyecto. Esta versión preliminar se distribuye como un archivo de `@cstmr-ai/cork` que incluye la versión en el nombre. Usa una copia de confianza o crea el archivo desde la raíz de tu copia local.

~~~sh
npm pack --ignore-scripts
~~~

### Guarda el paquete en tu proyecto

Copia el archivo que acabas de crear o uno de confianza al directorio `vendor/` de tu aplicación. El kit completo incluye una copia en `cork-docs/dist/downloads`. Desde el directorio que contiene el archivo `package.json` de la aplicación, usa el nombre exacto del archivo que copiaste. El ejemplo usa la versión preliminar con los cambios incompatibles. Si clonaste `main`, sustituye el nombre del archivo por el que muestra `npm pack` para la versión publicada.

~~~sh
npm install --save-dev ./vendor/cstmr-ai-cork-0.2.0-preview.3.tgz
npx --no-install cork --version
npx --no-install cork init rules --template library
npx --no-install cork build rules
node rules/report.mjs
~~~

Deberías ver `pie 1` y `tea 2`. Guarda el archivo del paquete, `package.json` y `package-lock.json` en el mismo commit para que `npm ci --include=dev` pueda reproducir la instalación. Si tu proyecto ignora `*.tgz`, añade una excepción para este archivo. También puedes usar un repositorio de artefactos con control de versiones.

> Las guías usan el comando `cork`. En una copia del repositorio, escribe `node lang/cork`. En una aplicación, usa `npx --no-install cork` o ejecuta `cork` en un script de npm. El comando compatible `crk` también funciona. Mientras esta versión preliminar se distribuya como archivo, evita instalar el paquete por el nombre `cork`.

## Elige una plantilla

| Caso de uso | Comando | Qué probar después de compilar |
| --- | --- | --- |
| Programa independiente | `cork init hello` | `cork run hello` |
| Función que se llama desde JavaScript | `cork init tags --template library` | `node tags/report.mjs` |
| Servicio que proporciona TypeScript | `cork init shop --template host` | `node shop/shop.mts` |

Añade `--agent` para generar una guía local para tu agente de programación. Antes de escribir, el generador comprueba si ya existen los archivos de la plantilla. Incluye `.gitattributes` en el commit para [resaltar el código en GitHub](tooling.md#highlight-cork-on-github). En un proyecto existente, empieza por [adoptar una regla](adoption.md) en un subdirectorio.

## Para continuar

[Lee diez líneas de Cork](language.md), [descubre por qué falla el ejemplo de la impresora](effects.md) o [resuelve un problema de instalación](troubleshooting.md). Estas guías están en inglés.

Esta traducción se mantiene a mano a partir de la [guía en inglés](getting-started.md). Al actualizarla, revisa las instrucciones y conserva los bloques de código originales. Las pruebas comparan todos los bloques de ambas guías.
